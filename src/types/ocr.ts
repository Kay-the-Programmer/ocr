export type ImageProcessingStatus =
  | 'queued'
  | 'preprocessing'
  | 'ocr'
  | 'detecting_tables'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OCRWord {
  text: string;
  confidence: number;
  bbox: BoundingBox;
  lineIndex: number;
  blockIndex: number;
}

export interface OCRLine {
  text: string;
  confidence: number;
  bbox: BoundingBox;
  words: OCRWord[];
}

export interface CropRect {
  /** Normalized 0..1 coordinates relative to rotated image */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PreprocessingOptions {
  rotation: number; // 0, 90, 180, 270
  fineAngle: number; // -15 to +15 degrees for deskew
  crop: CropRect | null;
  grayscale: boolean;
  contrast: number; // -100 to 100
  brightness: number; // -100 to 100
  noiseReduction: boolean;
  sharpen: boolean;
  binarize: boolean;
  binarizeMode: 'otsu' | 'adaptive' | 'manual';
  binarizeThreshold: number; // 0..255 for manual
}

export const DEFAULT_PREPROCESSING_OPTIONS: PreprocessingOptions = {
  rotation: 0,
  fineAngle: 0,
  crop: null,
  grayscale: false,
  contrast: 0,
  brightness: 0,
  noiseReduction: false,
  sharpen: false,
  binarize: false,
  binarizeMode: 'adaptive',
  binarizeThreshold: 140,
};

export interface TableCell {
  id: string;
  text: string;
  confidence: number;
  rowSpan: number;
  colSpan: number;
  hidden?: boolean; // covered by a merged cell
  bbox?: BoundingBox;
  isHeader?: boolean;
}

export interface ExtractedTable {
  id: string;
  name: string;
  bbox: BoundingBox;
  rows: TableCell[][];
  columnCount: number;
  detectionMethod: 'bordered' | 'borderless' | 'hybrid' | 'manual';
  confidence: number;
  hasHeaderRow: boolean;
}

export interface OCRResult {
  rawText: string;
  editedText: string;
  paragraphs: string[];
  words: OCRWord[];
  lines: OCRLine[];
  confidence: number;
  language: string;
  processingTimeMs: number;
  imageWidth: number;
  imageHeight: number;
  tables: ExtractedTable[];
  nonTableText: string;
  warnings: string[];
}

export interface DocumentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  addedAt: number;
  order: number;
  /** Stored original image as data URL (or blob resolved in memory) */
  originalDataUrl: string;
  /** Thumbnail data URL for fast gallery rendering */
  thumbnailDataUrl: string;
  /** Last preprocessed image data URL used for OCR */
  processedDataUrl?: string;
  /** Lightweight thumbnail of preprocessed image for smooth large-batch scrolling */
  processedThumbnailDataUrl?: string;
  preprocessing: PreprocessingOptions;
  status: ImageProcessingStatus;
  progress: number; // 0..100
  statusMessage?: string;
  error?: string;
  result?: OCRResult;
  includeInExport: boolean;
}

export interface OCRLanguage {
  code: string;
  label: string;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: OCRLanguage[] = [
  {code: 'eng', label: 'English', nativeName: 'English'},
  {code: 'spa', label: 'Spanish', nativeName: 'Español'},
  {code: 'fra', label: 'French', nativeName: 'Français'},
  {code: 'deu', label: 'German', nativeName: 'Deutsch'},
  {code: 'por', label: 'Portuguese', nativeName: 'Português'},
  {code: 'ita', label: 'Italian', nativeName: 'Italiano'},
  {code: 'nld', label: 'Dutch', nativeName: 'Nederlands'},
  {code: 'pol', label: 'Polish', nativeName: 'Polski'},
  {code: 'rus', label: 'Russian', nativeName: 'Русский'},
  {code: 'ara', label: 'Arabic', nativeName: 'العربية'},
  {code: 'chi_sim', label: 'Chinese (Simplified)', nativeName: '简体中文'},
  {code: 'jpn', label: 'Japanese', nativeName: '日本語'},
  {code: 'kor', label: 'Korean', nativeName: '한국어'},
  {code: 'hin', label: 'Hindi', nativeName: 'हिन्दी'},
];

export type OCRPageSegMode = 'auto' | 'auto_osd' | 'single_block' | 'sparse' | 'single_column';

export interface OCRConfig {
  languages: string[];
  pageSegMode: OCRPageSegMode;
  autoDetectTables: boolean;
  tableDetectionMode: 'hybrid' | 'bordered' | 'borderless';
  tableSensitivity: number; // 0.3..1.0
  minTableRows: number;
  minTableCols: number;
  autoDeskew: boolean;
  autoEnhanceLowContrast: boolean;
}

export const DEFAULT_OCR_CONFIG: OCRConfig = {
  languages: ['eng'],
  pageSegMode: 'auto',
  autoDetectTables: true,
  tableDetectionMode: 'hybrid',
  tableSensitivity: 0.65,
  minTableRows: 2,
  minTableCols: 2,
  autoDeskew: false,
  autoEnhanceLowContrast: true,
};

export interface ProcessingSession {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  config: OCRConfig;
  documents: DocumentItem[];
}

export interface SessionSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  documentCount: number;
  completedCount: number;
  tableCount: number;
  wordCount: number;
  avgConfidence: number;
}

export type WorkspaceView =
  | 'dashboard' | 'upload' | 'processing' | 'results'
  | 'documents' | 'import' | 'integration' | 'history' | 'settings';
export type ResultsSubView = 'image' | 'text' | 'tables' | 'split';

export interface PDFExportOptions {
  orientation: 'portrait' | 'landscape';
  pageSize: 'a4' | 'letter';
  marginMm: number;
  includeImages: boolean;
  includeText: boolean;
  includeTables: boolean;
  documentIds: string[];
  selectedTableIds: string[];
  title: string;
}

export interface GeneralExportSelection {
  documentIds: string[];
  selectedTableIds: string[];
  includeText: boolean;
  includeTables: boolean;
  includeImages: boolean;
  includeMetadata: boolean;
}

export interface AppPreferences {
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
  defaultConfig: OCRConfig;
}
