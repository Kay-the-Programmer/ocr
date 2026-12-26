import { ColumnLayout, ProductField, SourceTable } from '../../types/import';
import { generateId } from '../ImageImportService';
import { editDistance, readDate, readNumber } from './values';

/** What shops write at the top of each column. */
const HEADINGS: Record<ProductField, string[]> = {
  name: ['product name', 'product', 'item', 'item name', 'name', 'items', 'products', 'description of goods', 'particulars', 'goods', 'article', 'item description', 'product description', 'stock item', 'details'],
  quantity: ['quantity', 'qty', 'stock', 'in stock', 'stock qty', 'on hand', 'qty on hand', 'balance', 'bal', 'closing stock', 'closing balance', 'current stock', 'available', 'count', 'physical count', 'pcs', 'pieces', 'stock balance', 'quantity in stock', 'opening stock'],
  costPrice: ['purchase price', 'cost price', 'cost', 'buying price', 'unit cost', 'buying', 'cp', 'c p', 'bp', 'b p', 'order price', 'cost per unit', 'buy price', 'wholesale cost', 'supplier price', 'landed cost'],
  price: ['selling price', 'price', 'retail price', 'sale price', 'sales price', 'unit price', 'sp', 's p', 'retail', 'selling', 'sell price', 'rate', 'sell', 'rrp', 'price each'],
  category: ['category', 'type', 'group', 'department', 'dept', 'section', 'class', 'product type', 'product category'],
  sku: ['sku', 'code', 'item code', 'product code', 'stock code', 'item no', 'ref', 'reference', 'part no', 'part number', 'sku code', 'product id', 'item number'],
  barcode: ['barcode', 'bar code', 'ean', 'upc', 'gtin', 'ean code', 'scan code'],
  unit: ['unit', 'units', 'uom', 'unit of measure', 'measure', 'pack', 'packaging', 'unit type'],
  expiryDate: ['expiry date', 'expiry', 'exp', 'exp date', 'expires', 'best before', 'use by', 'expiration', 'expiration date', 'bbe'],
  description: ['description', 'notes', 'note', 'remarks', 'comment', 'comments', 'specification', 'size'],
};
/** Columns that would do harm if mistaken for a price or a count. */
const NOT_A_FIELD = ['total', 'amount', 'value', 'stock value', 'total value', 'total cost', 'total price', 'line total', 'no', 's n', 'sn', 'serial', 'serial no', 'date', 'signature', 'sign', 'sold', 'in', 'out', 'received', 'issued', 'profit', 'margin', 'vat', 'tax', 'reorder level', 'supplier'];

const clean = (h: string) => h.toLowerCase().replace(/\((.*?)\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(zmw|kwacha|k)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Which field a heading names, and how sure we are (0..1). */
export function matchHeading(heading: string): { field: ProductField | null; score: number } {
  const text = clean(heading);
  if (!text || /^\d/.test(text)) return { field: null, score: 0 };
  if (NOT_A_FIELD.includes(text)) return { field: null, score: 1 };

  let best: { field: ProductField | null; score: number } = { field: null, score: 0 };
  for (const [field, names] of Object.entries(HEADINGS) as [ProductField, string[]][]) {
    names.forEach((name, i) => {
      let score = 0;
      if (name === text) score = 1 - i * 0.002; // earlier names win a tie
      else if (Math.min(name.length, text.length) >= 4) {
        const d = editDistance(name, text);
        if (d <= (name.length >= 8 ? 2 : 1)) score = 0.9 - d * 0.05; // "Oty", "Seling Price"
      }
      if (score > best.score) best = { field, score };
    });
  }
  if (best.score > 0) return best;

  if (/\b(total|value|amount)\b/.test(text)) return { field: null, score: 0.8 };
  const has = (re: RegExp) => re.test(text);
  // What came in or went out is neither what is on the shelf nor a price.
  if (has(/\bstock (in(?! (hand|shop|store|stock)\b)|out|sold|purchased?|received|issued|bought|used|added|damaged)\b/) && !has(/\bprice\b/)) return { field: null, score: 0.8 };
  if (has(/expir|best before/)) return { field: 'expiryDate', score: 0.7 };
  if (has(/\b(cost|buying|purchase|order)\b/)) return { field: 'costPrice', score: 0.7 };
  if (has(/\b(sell|selling|retail|price)\b/)) return { field: 'price', score: 0.7 };
  if (has(/\b(qty|quantity|stock|balance)\b/)) return { field: 'quantity', score: 0.7 };
  if (has(/barcode/)) return { field: 'barcode', score: 0.7 };
  if (has(/\bcode\b/)) return { field: 'sku', score: 0.7 };
  if (has(/\b(product|item)\b/)) return { field: 'name', score: 0.7 };
  return { field: null, score: 0 };
}

const headingCount = (row: string[]) => row.filter((c) => matchHeading(c).score >= 0.7).length;
const looksNumeric = (c: string) => /\d/.test(c) && /^-?\d*\.?\d*$/.test(readNumber(c).value);

/** Headings are not always the first line: a shop name or date often sits above. */
export function findHeaderRow(rows: string[][]): number {
  let best = -1;
  let bestCount = 0;
  rows.slice(0, 6).forEach((row, i) => {
    const count = headingCount(row);
    const filled = row.filter((c) => c.trim()).length;
    if (row.some(looksNumeric)) return;
    if (count > bestCount && (count >= 2 || filled === 1) && count >= filled / 2) {
      best = i;
      bestCount = count;
    }
  });
  return best;
}

/** Is this line the headings again, as printed at the top of every page? */
export const isRepeatedHeading = (row: string[]): boolean =>
  headingCount(row) >= 2 && !row.some(looksNumeric);

function suggest(headers: string[], samples: string[][]): Pick<ColumnLayout, 'mapping' | 'guessed'> {
  const n = Math.max(headers.length, ...samples.map((s) => s.length));
  const mapping: (ProductField | null)[] = Array(n).fill(null);
  const guessed: boolean[] = Array(n).fill(false);
  const ruledOut = new Set<number>();
  const free = (f: ProductField) => !mapping.includes(f);

  const scored = headers
    .map((h, col) => ({ col, ...matchHeading(h) }))
    .sort((a, b) => b.score - a.score);
  for (const { col, field, score } of scored) {
    if (field === null) {
      if (score >= 0.8) ruledOut.add(col);
    } else if (free(field)) {
      mapping[col] = field;
    } else {
      ruledOut.add(col); // a second price or count: the user decides, we do not
    }
  }

  // What is left is suggested from what the column holds.
  const column = (c: number) => samples.map((r) => (r[c] ?? '').trim()).filter(Boolean);
  const share = (vals: string[], test: (v: string) => boolean) => (vals.length ? vals.filter(test).length / vals.length : 0);
  const open = () => mapping.map((m, c) => (m === null && !ruledOut.has(c) ? c : -1)).filter((c) => c >= 0 && column(c).length > 0);
  const put = (c: number, f: ProductField) => {
    mapping[c] = f;
    guessed[c] = true;
  };

  for (const c of open()) {
    const vals = column(c);
    if (free('barcode') && share(vals, (v) => /^\d{8,14}$/.test(v.replace(/[\s-]/g, ''))) >= 0.6) put(c, 'barcode');
    else if (free('expiryDate') && share(vals, (v) => /[-/ ]/.test(v) && /^\d{4}-\d{2}-\d{2}$/.test(readDate(v).value)) >= 0.6) put(c, 'expiryDate');
    // 1, 2, 3, 4…: line numbers
    else if (vals.length >= 3 && vals.every((v, i) => Number(v.replace(/\.$/, '')) === Number(vals[0].replace(/\.$/, '')) + i)) ruledOut.add(c);
  }
  if (free('name')) {
    const words = open()
      .filter((c) => share(column(c), (v) => /\p{L}{2}/u.test(v) && !looksNumeric(v)) >= 0.6)
      .sort((a, b) => column(b).join('').length / column(b).length - column(a).join('').length / column(a).length);
    if (words.length > 0) put(words[0], 'name');
  }
  // With no headings at all, numbers can only be told apart by how they look.
  if (free('quantity') && free('price') && free('costPrice')) {
    const numeric = open().filter((c) => share(column(c), looksNumeric) >= 0.7);
    const num = (c: number, r: string[]) => Number(readNumber(r[c] ?? '').value || NaN);
    const whole = numeric.find((c) => column(c).every((v) => !/[.,]\d{1,2}\D*$/.test(v) && Number.isInteger(Number(readNumber(v).value))));
    if (whole !== undefined && numeric.length > 1) put(whole, 'quantity');
    const prices = numeric.filter((c) => c !== whole);
    if (prices.length === 1) put(prices[0], 'price');
    if (prices.length === 2) {
      const [a, b] = prices;
      const both = samples.filter((r) => num(a, r) >= 0 && num(b, r) >= 0);
      const lower = both.filter((r) => num(a, r) <= num(b, r)).length / (both.length || 1);
      if (lower >= 0.8 || lower <= 0.2) {
        put(lower >= 0.8 ? a : b, 'costPrice');
        put(lower >= 0.8 ? b : a, 'price');
      }
    }
  }
  return { mapping, guessed };
}

export class ColumnMappingService {
  /** Changes when pages are added, removed or read again. */
  static keyFor(tables: SourceTable[]): string {
    let h = 0;
    for (const ch of JSON.stringify(tables.map((t) => [t.id, t.rows]))) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    return `${tables.length}:${h}`;
  }

  /** Group tables that are laid out alike, and suggest what each column is. */
  static layoutsFor(tables: SourceTable[]): ColumnLayout[] {
    const groups: { headers: string[]; signature: string; width: number; tables: { tableId: string; headerRow: number }[]; samples: string[][] }[] = [];
    for (const t of tables) {
      const width = Math.max(0, ...t.rows.map((r) => r.length));
      if (width === 0) continue;
      const headerRow = findHeaderRow(t.rows);
      const headers = headerRow >= 0 ? t.rows[headerRow] : [];
      const signature = headers.map((h) => matchHeading(h).field ?? '-').join(',');
      const body = t.rows.slice(headerRow + 1).filter((r) => r.some((c) => c.trim()));
      // No headings, same number of columns: the previous page carried on. Or
      // the pages were added out of order, and this is where the headings are.
      const alike = [...groups].reverse().filter((g) => g.width === width);
      const same = alike.find((g) => headerRow < 0 || g.signature === signature) ?? alike.find((g) => g.headers.length === 0);
      if (same) {
        if (same.headers.length === 0) Object.assign(same, { headers, signature });
        same.tables.push({ tableId: t.id, headerRow });
        if (same.samples.length < 30) same.samples.push(...body.slice(0, 15));
      } else {
        groups.push({ headers, signature, width, tables: [{ tableId: t.id, headerRow }], samples: body.slice(0, 30) });
      }
    }
    return groups.map((g) => {
      const headers = Array.from({ length: g.width }, (_, c) => g.headers[c] ?? '');
      return { id: generateId('layout'), tables: g.tables, headers, samples: g.samples, ...suggest(headers, g.samples) };
    });
  }

  /** One column per field: choosing a field here frees it wherever it was. */
  static assign(layout: ColumnLayout, column: number, field: ProductField | null): ColumnLayout {
    return {
      ...layout,
      mapping: layout.mapping.map((m, c) => (c === column ? field : m === field ? null : m)),
      guessed: layout.guessed.map((g, c) => (c === column ? false : g)),
    };
  }
}
