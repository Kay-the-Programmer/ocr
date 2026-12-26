import { ImportRow, ProductField } from '../../types/import';
import { barcodeCheckDigitOk, nameKey } from '../import/values';

export type RowLevel = 'valid' | 'incomplete' | 'invalid';
export interface RowIssue {
  field?: ProductField;
  message: string;
  /** error: cannot be sent. missing: can, but something is empty. notice: worth a look. */
  level: 'error' | 'missing' | 'notice';
  /** The other row this one clashes with. */
  otherId?: string;
}
export interface RowCheck {
  level: RowLevel;
  issues: RowIssue[];
}

/** Mirrors what the server accepts. The server checks again. */
const LIMITS: Partial<Record<ProductField, number>> = { name: 200, sku: 64, barcode: 64, category: 100, description: 2000 };
const MAX_NUMBER: Partial<Record<ProductField, number>> = { price: 99_999_999.99, costPrice: 99_999_999.99, quantity: 9_999_999.999 };
const LABEL: Partial<Record<ProductField, string>> = {
  name: 'Name', sku: 'SKU', barcode: 'Barcode', category: 'Category', description: 'Description',
  price: 'Selling price', costPrice: 'Purchase price', quantity: 'Quantity',
};

function checkRow(row: ImportRow): RowIssue[] {
  const v = row.values;
  const issues: RowIssue[] = [];
  const error = (field: ProductField, message: string) => issues.push({ field, message, level: 'error' });

  if (!v.name.trim()) error('name', 'Needs a name.');
  for (const [f, max] of Object.entries(LIMITS) as [ProductField, number][]) {
    if (v[f].trim().length > max) error(f, `${LABEL[f]} is longer than ${max} characters.`);
  }
  for (const [f, max] of Object.entries(MAX_NUMBER) as [ProductField, number][]) {
    const text = v[f].trim();
    if (!text) continue;
    if (/^-/.test(text) && Number(text) < 0) error(f, `${LABEL[f]} cannot be negative.`);
    else if (!/^\d+(\.\d+)?$/.test(text)) error(f, `${LABEL[f]} is not a number.`);
    else if (Number(text) > max) error(f, `${LABEL[f]} is too large.`);
  }
  if (/\s/.test(v.barcode.trim())) error('barcode', 'Barcode cannot contain spaces.');
  else if (!barcodeCheckDigitOk(v.barcode.trim())) {
    issues.push({ field: 'barcode', message: 'Barcode does not add up. A digit is probably misread.', level: 'notice' });
  }
  const day = v.expiryDate.trim();
  if (day) {
    const d = new Date(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) error('expiryDate', 'Expiry date is not a date.');
    else if (d.getTime() < Date.now() - 86_400_000) issues.push({ field: 'expiryDate', message: 'Already expired.', level: 'notice' });
  }
  if (!v.price.trim()) issues.push({ field: 'price', message: 'No selling price. The till will not sell it until it has one.', level: 'missing' });
  if (!v.quantity.trim()) issues.push({ field: 'quantity', message: 'No quantity. It will start at 0.', level: 'missing' });
  if (Number(v.price) > 0 && Number(v.costPrice) > Number(v.price)) {
    issues.push({ field: 'price', message: 'Sells for less than it cost.', level: 'notice' });
  }
  return issues;
}

export class SalePilotValidationService {
  /** Check every row that is going to be sent, alone and against the others. */
  static check(rows: ImportRow[]): Map<string, RowCheck> {
    const out = new Map<string, RowIssue[]>(rows.map((r) => [r.id, checkRow(r)]));
    const active = rows.filter((r) => r.selected);

    const clash = (field: ProductField, key: (r: ImportRow) => string, message: string, excuse?: (a: ImportRow, b: ImportRow) => boolean) => {
      const first = new Map<string, ImportRow>();
      for (const row of active) {
        const k = key(row);
        if (!k) continue;
        const other = first.get(k);
        if (!other) first.set(k, row);
        else if (!excuse?.(other, row)) out.get(row.id)!.push({ field, message, level: 'error', otherId: other.id });
      }
    };
    clash('sku', (r) => r.values.sku.trim().toLowerCase(), 'Another line has the same SKU.');
    clash('barcode', (r) => r.values.barcode.trim(), 'Another line has the same barcode.');
    clash('name', (r) => nameKey(r.values.name), 'This product is listed twice.', (a, b) =>
      // Same name on purpose, told apart by their codes.
      Boolean((a.values.sku && b.values.sku && a.values.sku !== b.values.sku) || (a.values.barcode && b.values.barcode && a.values.barcode !== b.values.barcode)));

    return new Map([...out].map(([id, issues]) => [id, {
      issues,
      level: issues.some((i) => i.level === 'error') ? 'invalid' : issues.some((i) => i.level === 'missing') ? 'incomplete' : 'valid',
    }]));
  }
}
