/** The details a product can have, in the order they are shown. */
export const PRODUCT_FIELDS = [
  'name', 'quantity', 'costPrice', 'price', 'category', 'sku', 'barcode', 'unit', 'expiryDate', 'description',
] as const;
export type ProductField = (typeof PRODUCT_FIELDS)[number];

export const FIELD_LABELS: Record<ProductField, string> = {
  name: 'Product name',
  sku: 'SKU',
  barcode: 'Barcode',
  category: 'Category',
  costPrice: 'Purchase price',
  price: 'Selling price',
  quantity: 'Quantity',
  unit: 'Unit',
  description: 'Description',
  expiryDate: 'Expiry date',
};

/** One table found on a page or in a spreadsheet, as plain text. */
export interface SourceTable {
  id: string;
  /** Page or sheet it came from, as shown to the user. */
  source: string;
  rows: string[][];
  /** How sure OCR was of each cell, 0..100. Absent for spreadsheets. */
  confidence?: number[][];
}

/** Tables laid out the same way share one mapping, so a 20-page book is mapped once. */
export interface ColumnLayout {
  id: string;
  /** Which table, and which of its rows holds the headings (-1: none). */
  tables: { tableId: string; headerRow: number }[];
  headers: string[];
  samples: string[][];
  mapping: (ProductField | null)[];
  /** Mapped from what the column contains, not from its heading. */
  guessed: boolean[];
}

export type RowStatus = 'pending' | 'sending' | 'created' | 'updated' | 'skipped' | 'failed';

export interface RowDecision {
  kind: 'create' | 'update' | 'skip';
  productId?: string;
  /** For an update: the only fields that will change. */
  fields?: ProductField[];
  /** For a new product: the user knows another has this name. */
  sameName?: boolean;
}

export interface ImportRow {
  /** Also the row's number on the server, which is what stops it being added twice. */
  id: string;
  values: Record<ProductField, string>;
  selected: boolean;
  /** Fields that were hard to read, or that we tidied: worth a look. */
  unclear: ProductField[];
  note?: string;
  sources: string[];
  decision?: RowDecision;
  status: RowStatus;
  productId?: string;
  error?: string;
  errorCode?: string;
}

export type ImportStage = 1 | 2 | 3 | 4 | 5 | 6;

export interface ImportJob {
  /** Also the import's number on the server. */
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  stage: ImportStage;
  /** The OCR session holding this import's photos. */
  sessionId: string;
  spreadsheets: SourceTable[];
  layouts: ColumnLayout[];
  /** What the layouts were made from, to notice pages added later. */
  tablesKey: string;
  rows: ImportRow[];
  /** The pages and columns the rows were made from, to notice a change. */
  rowsKey?: string;
  /** The user has corrected rows: making them again would lose that. */
  edited?: boolean;
  /** Lines that appeared on two pages and were kept once. */
  merged?: number;
  storeId?: string;
  storeName?: string;
  startedAt?: number;
  finishedAt?: number;
}

// ── What a shop system has to offer to be imported into ─────────────────────

export interface PosAccount {
  name: string;
  email: string;
}

export interface PosStore {
  id: string;
  name: string;
  available: boolean;
  reason?: string;
}

export interface PosProduct {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  packBarcodes: string[];
  category: string | null;
  price: number | null;
  costPrice: number | null;
  quantity: number | null;
  unit: string;
  description: string | null;
  expiryDate: string | null;
  archived: boolean;
  kind: string;
}

export interface PosRowResult {
  rowId: string;
  status: 'created' | 'updated' | 'failed';
  productId?: string;
  code?: string;
  message?: string;
}

/**
 * The one door between the import workspace and a shop system. SalePilot is
 * the first; another would implement this and nothing else would change.
 */
export interface PosConnector {
  readonly name: string;
  getAccount(): Promise<PosAccount>;
  listStores(): Promise<PosStore[]>;
  listProducts(storeId: string): Promise<PosProduct[]>;
  /** Must be safe to repeat: the same import and row may never be saved twice. */
  importRows(storeId: string, importId: string, rows: ImportRow[]): Promise<PosRowResult[]>;
  /** Rows this import has already saved, for when a reply was lost. */
  importedRows(storeId: string, importId: string): Promise<PosRowResult[]>;
}
