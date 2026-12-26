import { ImportRow, PosProduct, PRODUCT_FIELDS, ProductField } from '../../types/import';
import { editDistance, nameKey } from '../import/values';
import { salePilotUnit } from './SalePilotConnector';

export interface ProductMatch {
  product: PosProduct;
  by: 'SKU' | 'barcode' | 'name' | 'similar name';
}

const numbersIn = (key: string) => (key.match(/\d+(\.\d+)?[a-z%]*/g) ?? []).sort().join(' ');

/** 0..1. "Coke 500ml" and "Coke 330ml" are different products however alike they look. */
function similarity(a: string, b: string): number {
  if (numbersIn(a) !== numbersIn(b)) return 0;
  const longest = Math.max(a.length, b.length);
  const letters = 1 - editDistance(a, b) / longest;
  const [x, y] = [new Set(a.split(' ')), new Set(b.split(' '))];
  const shared = [...x].filter((w) => y.has(w)).length;
  return Math.max(letters, (2 * shared) / (x.size + y.size));
}

export const currentValue = (p: PosProduct, f: ProductField): string => {
  const v = p[f];
  return v === null || v === undefined ? '' : String(v);
};

export class SalePilotDuplicateDetectionService {
  static findMatches(rows: ImportRow[], products: PosProduct[]): Map<string, ProductMatch[]> {
    const add = (m: Map<string, PosProduct>, k: string | null | undefined, p: PosProduct) => {
      if (k && !m.has(k)) m.set(k, p);
    };
    const [sku, barcode, name] = [new Map<string, PosProduct>(), new Map<string, PosProduct>(), new Map<string, PosProduct>()];
    const keyed = products.map((p) => ({ p, key: nameKey(p.name) }));
    for (const { p, key } of keyed) {
      add(sku, p.sku?.trim().toLowerCase(), p);
      for (const b of [p.barcode, ...p.packBarcodes]) add(barcode, b?.trim(), p);
      add(name, key, p);
    }

    const out = new Map<string, ProductMatch[]>();
    for (const row of rows) {
      const key = nameKey(row.values.name);
      const found: ProductMatch[] = [];
      const put = (product: PosProduct | undefined, by: ProductMatch['by']) => {
        if (product && !found.some((m) => m.product.id === product.id)) found.push({ product, by });
      };
      put(sku.get(row.values.sku.trim().toLowerCase()), 'SKU');
      put(barcode.get(row.values.barcode.trim()), 'barcode');
      put(name.get(key), 'name');
      if (found.length === 0 && key.length >= 4) {
        keyed
          .filter((k) => Math.abs(k.key.length - key.length) <= 12)
          .map((k) => ({ p: k.p, s: similarity(key, k.key) }))
          .filter((k) => k.s >= 0.8)
          .sort((a, b) => b.s - a.s)
          .slice(0, 3)
          .forEach((k) => put(k.p, 'similar name'));
      }
      if (found.length > 0) out.set(row.id, found);
    }
    return out;
  }

  /**
   * Give every row that is still to be sent a decision, keeping the user's own
   * while it still makes sense. Nothing already in the shop is ever changed
   * without being asked: an exact match starts as "skip", a likely one stays
   * undecided until the user chooses.
   */
  static settle(rows: ImportRow[], matches: Map<string, ProductMatch[]>): ImportRow[] {
    return rows.map((row) => {
      if (!row.selected || row.status === 'created' || row.status === 'updated' || row.status === 'sending') return row;
      const found = matches.get(row.id) ?? [];
      const d = row.decision;
      const give = (decision: ImportRow['decision']): ImportRow =>
        decision?.kind === d?.kind ? { ...row, decision } : { ...row, decision, status: 'pending', error: undefined, errorCode: undefined };
      if (found.length === 0) return d?.kind === 'create' ? row : give({ kind: 'create' });
      if (d?.kind === 'update') {
        const match = found.find((m) => m.product.id === d.productId);
        const differs = match ? this.differences(row, match.product) : [];
        const fields = (d.fields ?? []).filter((f) => differs.includes(f));
        if (fields.length > 0) return give({ ...d, fields });
      }
      if (d?.kind === 'skip') return row;
      if (d?.kind === 'create' && d.sameName && this.canBeNew(found)) return row;
      return give(found.some((m) => m.by !== 'similar name') ? { kind: 'skip' } : undefined);
    });
  }

  /** Two products cannot share a SKU or a barcode. A name they can. */
  static canBeNew(found: ProductMatch[]): boolean {
    return !found.some((m) => m.by === 'SKU' || m.by === 'barcode');
  }

  /** Rows that would change a product another row changes too. */
  static updatedTwice(rows: ImportRow[]): Set<string> {
    const first = new Map<string, string>();
    const out = new Set<string>();
    for (const r of rows) {
      const id = r.selected && r.decision?.kind === 'update' ? r.decision.productId : undefined;
      if (!id) continue;
      if (first.has(id)) out.add(r.id);
      else first.set(id, r.id);
    }
    return out;
  }

  /** Details the row has that the product does not have already. */
  static differences(row: ImportRow, product: PosProduct): ProductField[] {
    return PRODUCT_FIELDS.filter((f) => {
      const next = row.values[f].trim();
      if (!next) return false;
      const now = currentValue(product, f);
      if (f === 'price' || f === 'costPrice' || f === 'quantity') return now === '' || Number(next) !== Number(now);
      if (f === 'unit') return salePilotUnit(next) !== now;
      if (f === 'category') return next.toLowerCase() !== now.trim().toLowerCase();
      return next !== now.trim();
    });
  }
}
