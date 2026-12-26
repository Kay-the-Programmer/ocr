import { ImportRow, PosAccount, PosConnector, PosProduct, PosRowResult, PosStore, ProductField } from '../../types/import';
import { SalePilotAuthService } from './SalePilotAuthService';

const at = (storeId: string) => `/stores/${encodeURIComponent(storeId)}`;

export class SalePilotAccountService {
  static getAccount(): Promise<PosAccount> {
    return SalePilotAuthService.request<PosAccount>('/account');
  }
}

export class SalePilotStoreService {
  static async listStores(): Promise<PosStore[]> {
    return (await SalePilotAuthService.request<{ stores: PosStore[] }>('/stores')).stores;
  }
}

/** SalePilot sells by the piece or by the kilogram. A box or a bottle is a piece. */
export const salePilotUnit = (unit: string): 'unit' | 'kg' =>
  /^(kgs?|kilos?|kilograms?)\.?$/i.test(unit.trim()) ? 'kg' : 'unit';

const isNumber = (f: ProductField) => f === 'price' || f === 'costPrice' || f === 'quantity';

export class SalePilotProductService {
  static async listProducts(storeId: string): Promise<PosProduct[]> {
    const all: PosProduct[] = [];
    let after = '';
    for (;;) {
      const page = await SalePilotAuthService.request<{ products: PosProduct[]; next: string | null }>(
        `${at(storeId)}/products?after=${encodeURIComponent(after)}`
      );
      all.push(...page.products);
      if (!page.next) return all;
      after = page.next;
    }
  }

  static toPayload(row: ImportRow) {
    const fields: Record<string, string | number> = {};
    for (const [f, value] of Object.entries(row.values) as [ProductField, string][]) {
      if (!value.trim()) continue; // left empty here is left out there
      fields[f] = f === 'unit' ? salePilotUnit(value) : isNumber(f) ? Number(value) : value.trim();
    }
    return row.decision?.kind === 'update'
      ? { rowId: row.id, action: 'update', productId: row.decision.productId, updateFields: row.decision.fields, fields }
      : { rowId: row.id, action: 'create', allowSameName: row.decision?.sameName === true, fields };
  }

  static async importRows(storeId: string, importId: string, rows: ImportRow[]): Promise<PosRowResult[]> {
    const body = { importId, rows: rows.map((r) => this.toPayload(r)) };
    return (await SalePilotAuthService.request<{ results: PosRowResult[] }>(`${at(storeId)}/products/bulk-import`, { method: 'POST', body })).results;
  }

  static async importedRows(storeId: string, importId: string): Promise<PosRowResult[]> {
    return (await SalePilotAuthService.request<{ rows: PosRowResult[] }>(`${at(storeId)}/imports/${encodeURIComponent(importId)}`)).rows;
  }
}

export const salePilot: PosConnector = {
  name: 'SalePilot',
  getAccount: () => SalePilotAccountService.getAccount(),
  listStores: () => SalePilotStoreService.listStores(),
  listProducts: (s) => SalePilotProductService.listProducts(s),
  importRows: (s, i, r) => SalePilotProductService.importRows(s, i, r),
  importedRows: (s, i) => SalePilotProductService.importedRows(s, i),
};
