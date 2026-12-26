import { ColumnLayout, ImportRow, PRODUCT_FIELDS, ProductField, SourceTable } from '../../types/import';
import { isRepeatedHeading } from './ColumnMappingService';
import { nameKey, Read, readBarcode, readDate, readNumber, readText } from './values';

const LOW_CONFIDENCE = 65;
const TOTAL_LINE = /^(grand\s+|sub[\s-]?)?totals?\b|^(balance\s+)?(carried|brought)\s+(forward|down)|^(bal\.?\s*)?[bc]\s*\/\s*[fd]\b/i;

export const emptyValues = (): Record<ProductField, string> =>
  Object.fromEntries(PRODUCT_FIELDS.map((f) => [f, ''])) as Record<ProductField, string>;

export const newRow = (over: Partial<ImportRow> = {}): ImportRow => ({
  id: crypto.randomUUID(),
  values: emptyValues(),
  selected: true,
  unclear: [],
  sources: [],
  status: 'pending',
  ...over,
});

export function readField(field: ProductField, raw: string): Read {
  switch (field) {
    case 'quantity':
    case 'price':
    case 'costPrice':
      return readNumber(raw);
    case 'expiryDate':
      return readDate(raw);
    case 'barcode':
      return readBarcode(raw);
    default:
      return readText(raw);
  }
}

/** The same product seen in two photos: nothing written differently. */
function agree(a: ImportRow, b: ImportRow): boolean {
  return PRODUCT_FIELDS.every((f) => {
    const [x, y] = [a.values[f], b.values[f]];
    return !x || !y || x === y || (f === 'name' && nameKey(x) === nameKey(y));
  });
}

export class ProductExtractionService {
  static extract(tables: SourceTable[], layouts: ColumnLayout[]): { rows: ImportRow[]; merged: number } {
    const byId = new Map(tables.map((t) => [t.id, t]));
    const order = new Map(tables.map((t, i) => [t.id, i]));
    const parts = layouts
      .flatMap((layout) => layout.tables.map((t) => ({ layout, ...t })))
      .sort((a, b) => (order.get(a.tableId) ?? 0) - (order.get(b.tableId) ?? 0));

    const found: ImportRow[] = [];
    const byLayout = new Map<string, ImportRow[]>();
    for (const { layout, tableId, headerRow } of parts) {
      const table = byId.get(tableId);
      if (!table || !layout.mapping.includes('name')) continue;
      const mapped = layout.mapping.filter(Boolean).length;
      const fromTable: ImportRow[] = [];
      // "7500" in a column of "75.00"s has probably lost its point.
      const cents = (s: string) => /\d[.,]\d{2}\D*$/.test(s.trim());
      const inCents = layout.mapping.map((f, c) => {
        if (f !== 'price' && f !== 'costPrice') return false;
        const vals = table.rows.slice(headerRow + 1).map((r) => r[c] ?? '').filter((s) => /\d/.test(s));
        return vals.length >= 3 && vals.filter(cents).length / vals.length >= 0.6;
      });

      table.rows.forEach((cells, r) => {
        if (r <= headerRow || isRepeatedHeading(cells)) return;
        const row = newRow({ sources: [table.source] });
        layout.mapping.forEach((field, c) => {
          if (!field) return;
          const raw = cells[c] ?? '';
          const read = readField(field, raw);
          row.values[field] = read.value;
          const conf = table.confidence?.[r]?.[c];
          if (read.value && (read.unclear || (inCents[c] && !cents(raw)) || (conf !== undefined && conf < LOW_CONFIDENCE))) row.unclear.push(field);
          if (field === 'quantity' && read.unit && !row.values.unit) row.values.unit = read.unit;
        });
        const filled = PRODUCT_FIELDS.filter((f) => row.values[f]);
        if (filled.length === 0) return;
        if (TOTAL_LINE.test(row.values.name)) {
          row.selected = false;
          row.note = 'Looks like a total, not a product.';
        }
        fromTable.push(row);
      });

      if (mapped > 1) byLayout.set(layout.id, [...(byLayout.get(layout.id) ?? []), ...fromTable]);
      found.push(...fromTable);
    }

    // A name with nothing beside it, in a book where the rest have figures, is
    // a heading such as "DRINKS" or a product the shop has none of. Judged over
    // all pages laid out alike, so one emptier page is not treated differently.
    const alone = (row: ImportRow) => PRODUCT_FIELDS.every((f) => f === 'name' || !row.values[f]);
    for (const rows of byLayout.values()) {
      if (rows.filter(alone).length >= rows.length / 2) continue;
      for (const row of rows) {
        if (!row.selected || !alone(row)) continue;
        row.selected = false;
        row.note = 'Only a name: a heading, or nothing in stock. Tick it to add it.';
      }
    }

    // Photos of a book overlap. A line that says the same on two pages is one
    // product; on the same page, or with a different figure, the user decides.
    const kept: ImportRow[] = [];
    const seen = new Map<string, ImportRow[]>();
    let merged = 0;
    for (const row of found) {
      const v = row.values;
      const keys = [v.sku && `s:${v.sku.toLowerCase()}`, v.barcode && `b:${v.barcode}`, v.name && `n:${nameKey(v.name)}`].filter(Boolean);
      const twin = row.selected
        ? keys.flatMap((k) => seen.get(k) ?? []).find((o) => !o.sources.includes(row.sources[0]) && agree(o, row))
        : undefined;
      if (twin) {
        for (const f of PRODUCT_FIELDS) {
          if (!twin.values[f] && v[f]) {
            twin.values[f] = v[f];
            if (row.unclear.includes(f)) twin.unclear.push(f);
          }
        }
        twin.sources.push(...row.sources);
        twin.note = `Same line on ${twin.sources.join(' and ')}, kept once.`;
        merged++;
        continue;
      }
      kept.push(row);
      if (row.selected) for (const k of keys) seen.set(k, [...(seen.get(k) ?? []), row]);
    }
    return { rows: kept, merged };
  }
}
