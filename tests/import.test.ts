import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { ImportJob, ImportRow, PosConnector, PosProduct, PosRowResult, ProductField, SourceTable } from '../src/types/import';
import { ColumnMappingService, matchHeading } from '../src/services/import/ColumnMappingService';
import { ProductExtractionService, emptyValues, newRow } from '../src/services/import/ProductExtractionService';
import { SourceTableService } from '../src/services/import/SourceTableService';
import { ImportReportService } from '../src/services/import/ImportReportService';
import { barcodeCheckDigitOk, nameKey, readBarcode, readDate, readNumber } from '../src/services/import/values';
import { SalePilotValidationService } from '../src/services/salepilot/SalePilotValidationService';
import { SalePilotDuplicateDetectionService } from '../src/services/salepilot/SalePilotDuplicateDetectionService';
import { SalePilotImportService } from '../src/services/salepilot/SalePilotImportService';
import { NotConnectedError, SalePilotError, UnreachableError } from '../src/services/salepilot/SalePilotAuthService';
import { SalePilotProductService } from '../src/services/salepilot/SalePilotConnector';

const table = (rows: string[][], source = 'Page 1', confidence?: number[][]): SourceTable => ({ id: crypto.randomUUID(), source, rows, confidence });
const extract = (...tables: SourceTable[]) => ProductExtractionService.extract(tables, ColumnMappingService.layoutsFor(tables));
const row = (v: Partial<Record<ProductField, string>>, over: Partial<ImportRow> = {}) => newRow({ values: { ...emptyValues(), ...v }, ...over });
const product = (p: Partial<PosProduct>): PosProduct => ({
  id: 'p1', name: 'X', sku: null, barcode: null, packBarcodes: [], category: null, price: null, costPrice: null,
  quantity: null, unit: 'unit', description: null, expiryDate: null, archived: false, kind: 'stock', ...p,
});

test('numbers as shops write them', () => {
  for (const [raw, value, unclear] of [
    ['K1,250.00', '1250', false], ['ZMW 45', '45', false], ['45/=', '45', false], ['1 250', '1250', false], ['1.250,50', '1250.5', false],
    ['12,50', '12.5', true], ['1.250', '1.25', true], ['O.50', '0.5', true], ['2S', '25', true], ['-', '', false], ['nil', '', false], ['', '', false],
    ['-5', '-5', false], ['(5)', '-5', false], ['0', '0', false], ['.5', '0.5', false], ['0.750', '0.75', false],
    ['abc', 'abc', true], ['12 50', '12 50', true], ['1,25,0', '1,25,0', true], ['1.2.3', '1.2.3', true],
  ] as const) {
    const r = readNumber(raw);
    assert.deepEqual([r.value, r.unclear], [value, unclear], raw);
  }
  assert.equal(readNumber('24 bottles').unit, 'bottles');
});

test('dates are day first, and never invented', () => {
  assert.equal(readDate('05/03/2027').value, '2027-03-05');
  assert.equal(readDate('2027-3-5').value, '2027-03-05');
  assert.equal(readDate('5 Mar 27').value, '2027-03-05');
  assert.deepEqual(readDate('02/2028'), { value: '2028-02-29', unclear: true });
  assert.deepEqual(readDate('03/25/2027'), { value: '2027-03-25', unclear: true });
  assert.equal(readDate('31/02/2027').value, '31/02/2027');
});

test('barcodes', () => {
  assert.ok(barcodeCheckDigitOk('4006381333931'));
  assert.ok(!barcodeCheckDigitOk('4006381333932'));
  assert.ok(barcodeCheckDigitOk('036000291452'));
  assert.ok(barcodeCheckDigitOk('SHOP-1'));
  assert.deepEqual(readBarcode('400638I333931'), { value: '4006381333931', unclear: true });
});

test('headings: the two examples, and OCR slips', () => {
  const fields = (h: string[]) => h.map((x) => matchHeading(x).field);
  assert.deepEqual(fields(['Product Name', 'Qty', 'Cost Price', 'Selling Price']), ['name', 'quantity', 'costPrice', 'price']);
  assert.deepEqual(fields(['Item', 'Stock', 'Buying Price', 'Retail Price']), ['name', 'quantity', 'costPrice', 'price']);
  assert.deepEqual(fields(['Seling Prlce', 'Quantlty', 'Expiry', 'Bar code', 'Item Code']), ['price', 'quantity', 'expiryDate', 'barcode', 'sku']);
  assert.deepEqual(fields(['Total', 'Stock Value', 'S/N', 'Amount (K)', 'Date']), [null, null, null, null, null]);
});

test('a book of pages: title above, headings repeated, headings missing, totals', () => {
  const { rows, merged } = extract(
    table([['MWANZA TRADING', '', '', ''], ['Item', 'Stock', 'Buying Price', 'Retail Price'], ['Sugar 2kg', '24', '38.50', 'K45.00'], ['Rice 5kg', '10', '90', '120'], ['Total', '34', '', '']], 'Page 1'),
    table([['Rice 5kg', '10', '90', '120'], ['Soap', '100', '', '15']], 'Page 2'),
    table([['Item', 'Stock', 'Buying Price', 'Retail Price'], ['Oil', '4', '50', '65'], ['Item', 'Stock', 'Buying Price', 'Retail Price'], ['Salt', '6', '8', '10']], 'Page 3'),
  );
  assert.deepEqual(rows.filter((r) => r.selected).map((r) => [r.values.name, r.values.quantity, r.values.costPrice, r.values.price]), [
    ['Sugar 2kg', '24', '38.5', '45'], ['Rice 5kg', '10', '90', '120'], ['Soap', '100', '', '15'], ['Oil', '4', '50', '65'], ['Salt', '6', '8', '10'],
  ]);
  assert.equal(merged, 1);
  assert.deepEqual(rows[1].sources, ['Page 1', 'Page 2']);
  assert.match(rows.find((r) => !r.selected)!.note!, /total/);
});

test('repeats are only merged when nothing differs, and never on one page', () => {
  const head = ['Product', 'Qty', 'Price'];
  const differs = extract(table([head, ['Milk', '5', '10'], ['Tea', '1', '2']], 'Page 1'), table([head, ['Milk', '8', '10'], ['Jam', '1', '2']], 'Page 2'));
  assert.equal(differs.rows.length, 4);
  const samePage = extract(table([head, ['Milk', '5', '10'], ['Milk', '5', '10'], ['Tea', '1', '2']]));
  assert.equal(samePage.rows.length, 3);
  const checks = SalePilotValidationService.check(samePage.rows);
  assert.equal(checks.get(samePage.rows[1].id)!.level, 'invalid');
  assert.equal(checks.get(samePage.rows[1].id)!.issues.at(-1)!.otherId, samePage.rows[0].id);
});

test('section headings are set aside, plain lists of names are not', () => {
  const book = extract(table([['Product', 'Qty', 'Price'], ['DRINKS', '', ''], ['Fanta', '4', '12'], ['Coke', '5', '12']]));
  assert.deepEqual(book.rows.map((r) => r.selected), [false, true, true]);
  assert.ok(extract(table([['Product', 'Qty'], ['Fanta', ''], ['Coke', '']])).rows.every((r) => r.selected));
});

test('no headings: suggestions from the contents, marked as guesses', () => {
  const [layout] = ColumnMappingService.layoutsFor([table([
    ['1', 'Sugar 2kg', '24', '38.50', '45.00'], ['2', 'Rice 5kg', '10', '90.00', '120.50'], ['3', 'Soap bar', '100', '9.75', '15.00'],
  ])]);
  assert.deepEqual(layout.mapping, [null, 'name', 'quantity', 'costPrice', 'price']);
  assert.deepEqual(layout.guessed, [false, true, true, true, true]);
  const moved = ColumnMappingService.assign(layout, 3, 'price');
  assert.deepEqual(moved.mapping, [null, 'name', 'quantity', 'price', null]);
});

test('45.00 is a price, not a count, even with no headings', () => {
  const [l] = ColumnMappingService.layoutsFor([table([['Sugar 2kg', '', '38.50', '45.00'], ['Rice 5kg', '', '90.00', '120.00'], ['Oil', '', '62.00', '75.00']])]);
  assert.deepEqual(l.mapping, ['name', null, 'costPrice', 'price']);
});

test('pages added out of order still follow the page with the headings', () => {
  const later = table([['Salt', '4', '4', '12'], ['Rice', '9', '2', '90']]);
  const first = { ...table([['Item', 'Opening Stock', 'Closing Stock', 'Selling Price'], ['Sugar', '9', '7', '35']]), id: 'headed' };
  const layouts = ColumnMappingService.layoutsFor([later, first]);
  assert.equal(layouts.length, 1);
  assert.deepEqual(layouts[0].mapping, ['name', null, 'quantity', 'price']);
  assert.deepEqual(layouts[0].tables.map((t) => t.headerRow), [-1, 0]);
});

test('a daily stock sheet: only what is left counts, not what came in or was sold', () => {
  for (const h of ['Stock Purchase', 'Stock In', 'Stock Sold', 'Stock Out']) assert.equal(matchHeading(h).field, null, h);
  assert.equal(matchHeading('Stock in hand').field, 'quantity');
  const [l] = ColumnMappingService.layoutsFor([table([['Item', 'Opening Stock', 'Stock In', 'Stock Purchase', 'Purchase Price', 'Selling Price', 'Stock Sold', 'Closing Stock'], ['Sugar', '9', '9', '', '20', '35', '2', '7']])]);
  assert.deepEqual(l.mapping, ['name', null, null, null, 'costPrice', 'price', null, 'quantity']);
});

test('a second price column is left for the user', () => {
  const [l] = ColumnMappingService.layoutsFor([table([['Item', 'Price', 'Selling Price'], ['Sugar', '10', '12']])]);
  assert.deepEqual(l.mapping, ['name', null, 'price']);
});

test('hard-to-read cells are marked', () => {
  const { rows } = extract(table([['Item', 'Qty'], ['Sugar', '2S'], ['Tea', '4']], 'Page 1', [[90, 90], [90, 90], [40, 90]]));
  assert.deepEqual(rows.map((r) => r.unclear), [['quantity'], ['name']]);
});

test('a price that lost its decimal point is marked', () => {
  const { rows } = extract(table([['Item', 'Price'], ['Oil', '7500'], ['Tea', '12.00'], ['Jam', '18.50']]));
  assert.deepEqual(rows.map((r) => r.unclear), [['price'], [], []]);
});

test('spreadsheets keep codes, dates and long numbers', async () => {
  const ws = XLSX.utils.aoa_to_sheet([['Item', 'Barcode', 'Code', 'Price', 'Expiry'], ['Tea', 6009880000013, '007', 12.5, new Date(Date.UTC(2027, 2, 31))]], { cellDates: false, UTC: true } as never);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'S');
  const [t] = await SourceTableService.fromSpreadsheet(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'a.xlsx'));
  assert.deepEqual(t.rows[1].slice(0, 4), ['Tea', '6009880000013', '007', '12.5']);
  assert.match(t.rows[1][4], /^2027-03-3[01]$/);
  const [c] = await SourceTableService.fromSpreadsheet(new File(['Item,Code,Qty\nTea,007,5\n"Rice, 5kg",0012345678905,3\n'], 'a.csv'));
  assert.deepEqual(c.rows.slice(1), [['Tea', '007', '5'], ['Rice, 5kg', '0012345678905', '3']]);
  await assert.rejects(SourceTableService.fromSpreadsheet(new File([''], 'empty.csv')), /empty/);
});

test('validation', () => {
  const rows = [
    row({ name: 'Good', price: '5', quantity: '1' }), row({ name: 'No price', quantity: '1' }), row({ price: '5' }), row({ name: 'Bad', price: '5x', quantity: '1' }),
    row({ name: 'Neg', price: '5', quantity: '-1' }), row({ name: 'S1', sku: 'a', price: '1', quantity: '1' }), row({ name: 'S2', sku: 'A', price: '1', quantity: '1' }),
    row({ name: 'Good', price: '5', quantity: '1' }, { selected: false }), row({ name: 'Tee', sku: 'T1', price: '1', quantity: '1' }), row({ name: 'Tee', sku: 'T2', price: '1', quantity: '1' }),
  ];
  const c = SalePilotValidationService.check(rows);
  assert.deepEqual(rows.map((r) => c.get(r.id)!.level), ['valid', 'incomplete', 'invalid', 'invalid', 'invalid', 'valid', 'invalid', 'valid', 'valid', 'valid']);
});

test('matching against the shop', () => {
  const shop = [product({ id: 'a', name: 'Coca-Cola 500 ml', sku: 'C5', packBarcodes: ['4006381333931'] }), product({ id: 'b', name: 'Mazoe Orange Crush 2L' })];
  const rows = [row({ name: 'coca cola 500ml' }), row({ name: 'Coca-Cola 330ml' }), row({ name: 'Mazoe Orange Crash 2L' }), row({ name: 'Other', sku: 'c5' }), row({ name: 'Crate', barcode: '4006381333931' }), row({ name: 'Bread' })];
  const m = SalePilotDuplicateDetectionService.findMatches(rows, shop);
  assert.deepEqual(rows.map((r) => m.get(r.id)?.[0]?.by), ['name', undefined, 'similar name', 'SKU', 'barcode', undefined]);
  assert.equal(nameKey('Coca-Cola 500 ml'), 'coca cola 500ml');
  assert.deepEqual(SalePilotDuplicateDetectionService.differences(row({ name: 'Tea', price: '5.00', quantity: '3', unit: 'box', category: 'drinks' }), product({ name: 'Tea', price: 5, quantity: 2, category: 'Drinks' })), ['quantity']);
});

test('nothing in the shop is changed unless the user says so', () => {
  const D = SalePilotDuplicateDetectionService;
  const shop = [product({ id: 'a', name: 'Tea', price: 5 }), product({ id: 'b', name: 'Mazoe Orange Crush 2L' }), product({ id: 'c', name: 'Pen', sku: 'P1' })];
  const rows = [row({ name: 'tea', price: '6' }), row({ name: 'Mazoe Orange Crash 2L' }), row({ name: 'Bread' }), row({ name: 'Biro', sku: 'p1' })];
  const settled = D.settle(rows, D.findMatches(rows, shop));
  assert.deepEqual(settled.map((r) => r.decision?.kind), ['skip', undefined, 'create', 'skip']);
  // A choice is kept, less anything that no longer differs.
  const chosen = settled.map((r, i) => (i === 0 ? { ...r, decision: { kind: 'update' as const, productId: 'a', fields: ['price', 'quantity'] as ProductField[] } } : i === 3 ? { ...r, decision: { kind: 'create' as const, sameName: true } } : r));
  const again = D.settle(chosen, D.findMatches(chosen, shop));
  assert.deepEqual(again[0].decision, { kind: 'update', productId: 'a', fields: ['price'] });
  assert.equal(again[3].decision?.kind, 'skip');
  // Marked new, but the shop has it now.
  const later = [row({ name: 'Bread' }, { decision: { kind: 'create' } })];
  assert.equal(D.settle(later, D.findMatches(later, [product({ name: 'bread' })]))[0].decision?.kind, 'skip');
});

test('what is sent: empty is left out, units are translated', () => {
  const r = row({ name: ' Tea ', price: '5.50', unit: 'Bottles' }, { decision: { kind: 'create' } });
  assert.deepEqual(SalePilotProductService.toPayload(r), { rowId: r.id, action: 'create', allowSameName: false, fields: { name: 'Tea', price: 5.5, unit: 'unit' } });
});

/** A stand-in for the shop that keeps the server's promise: one id, one save. */
function shop(fail: (call: number) => 'before' | 'after' | Error | null = () => null) {
  const saved = new Map<string, PosRowResult>();
  let calls = 0;
  let writes = 0;
  const connector: PosConnector = {
    name: 'Test', getAccount: async () => ({ name: '', email: '' }), listStores: async () => [], listProducts: async () => [],
    importedRows: async () => [...saved.values()],
    importRows: async (_s, _i, rows) => {
      const f = fail(++calls);
      if (f === 'before') throw new UnreachableError();
      if (f instanceof Error) throw f;
      const out = rows.map((r) => {
        if (!saved.has(r.id)) {
          if (r.values.name === 'bad') return { rowId: r.id, status: 'failed' as const, code: 'X', message: 'Refused' };
          writes++;
          saved.set(r.id, { rowId: r.id, status: 'created', productId: `p-${r.id}` });
        }
        return saved.get(r.id)!;
      });
      if (f === 'after') throw new UnreachableError();
      return out;
    },
  };
  return { connector, writes: () => writes, calls: () => calls };
}
const job = (rows: ImportRow[]): ImportJob => ({ id: 'job-00001', name: 'J', createdAt: 0, updatedAt: 0, stage: 6, sessionId: '', spreadsheets: [], layouts: [], tablesKey: '', rows, storeId: 's' });
const many = (n: number) => Array.from({ length: n }, (_, i) => row({ name: `P${i}` }, { decision: { kind: 'create' } }));
const noWait = async () => {};

test('a lost reply is asked for again and nothing is added twice', async () => {
  const s = shop((c) => (c === 2 ? 'after' : null));
  let last: ImportRow[] = [];
  const out = await SalePilotImportService.run(job(many(120)), s.connector, async (r) => { last = r; }, noWait);
  assert.deepEqual([out.finished, s.writes(), s.calls()], [true, 120, 4]);
  assert.ok(last.every((r) => r.status === 'created' && r.productId));
});

test('stopping half-way: saved rows are known, and carrying on sends only the rest', async () => {
  let online = true;
  const s = shop((c) => (online && c < 2 ? null : online ? 'before' : null));
  let last: ImportRow[] = [];
  const first = await SalePilotImportService.run(job(many(120)), s.connector, async (r) => { last = r; }, noWait);
  assert.equal(first.finished, false);
  assert.deepEqual([last.filter((r) => r.status === 'created').length, last.filter((r) => r.status === 'sending').length], [50, 50]);
  online = false;
  const second = await SalePilotImportService.run(job(last), s.connector, async (r) => { last = r; }, noWait);
  assert.deepEqual([second.finished, s.writes()], [true, 120]);
});

test('an ended connection stops cleanly; refusals and skips are recorded', async () => {
  let last: ImportRow[] = [];
  const save = async (r: ImportRow[]) => { last = r; };
  const ended = await SalePilotImportService.run(job(many(3)), shop(() => new NotConnectedError()).connector, save, noWait);
  assert.deepEqual([ended.reconnect, last.every((r) => r.status === 'pending')], [true, true]);

  const rows = [...many(1), row({ name: 'bad' }, { decision: { kind: 'create' } }), row({ name: 'have' }, { decision: { kind: 'skip' } }), row({ name: 'left' }, { selected: false })];
  await SalePilotImportService.run(job(rows), shop().connector, save, noWait);
  assert.deepEqual(last.map((r) => r.status), ['created', 'failed', 'skipped', 'pending']);
  assert.deepEqual(SalePilotImportService.summary(last), { detected: 4, approved: 3, created: 1, updated: 0, skipped: 1, failed: 1, waiting: 0 });

  const s = shop((c) => (c === 1 ? new SalePilotError(500, 'No', 'BATCH_FAILED') : null));
  await SalePilotImportService.run(job(many(60)), s.connector, save, noWait);
  assert.deepEqual([last.filter((r) => r.status === 'failed').length, last.filter((r) => r.status === 'created').length], [50, 10]);
});

test('the report cannot run formulas in Excel', () => {
  const csv = ImportReportService.toCsv(job([row({ name: '=HYPERLINK("http://x")', quantity: '-1' })]));
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.match(csv, /,-1,/);
});
