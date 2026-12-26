import * as UTIF from 'utif';
import {
  DEFAULT_PREPROCESSING_OPTIONS,
  DocumentItem,
} from '../types/ocr';

const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'image/tif',
]);

const SUPPORTED_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'bmp',
  'tif',
  'tiff',
]);

const MAX_DIMENSION = 3200; // Memory-safe upper bound while keeping OCR crisp
const THUMB_MAX_DIM = 360;

export function generateId(prefix = 'doc'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isSupportedImageFile(file: File): boolean {
  if (SUPPORTED_MIME_TYPES.has(file.type.toLowerCase())) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_EXTENSIONS.has(ext);
}

function isTiffFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return mime === 'image/tiff' || mime === 'image/tif' || ext === 'tif' || ext === 'tiff';
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image data.'));
    img.src = src;
  });
}

function canvasToDataUrl(canvas: HTMLCanvasElement, mimeType = 'image/png', quality = 0.92): string {
  if (mimeType === 'image/jpeg' || mimeType === 'image/webp') {
    return canvas.toDataURL(mimeType, quality);
  }
  return canvas.toDataURL('image/png');
}

function createScaledCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  maxDim: number
): HTMLCanvasElement {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas 2D context.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, dw, dh);
  return canvas;
}

async function decodeTiffToCanvas(file: File): Promise<HTMLCanvasElement> {
  const buffer = await file.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    throw new Error(`No image frames found inside TIFF file "${file.name}".`);
  }
  const first = ifds[0];
  UTIF.decodeImage(buffer, first);
  const rgba = UTIF.toRGBA8(first);
  const width = first.width || (first.t256?.[0] ?? 0);
  const height = first.height || (first.t257?.[0] ?? 0);
  if (!width || !height) {
    throw new Error(`Invalid dimensions inside TIFF file "${file.name}".`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas 2D context.');
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export interface ImportResult {
  items: DocumentItem[];
  rejected: { name: string; reason: string }[];
}

export class ImageImportService {
  static async importFiles(
    files: File[] | FileList,
    startingOrder = 0
  ): Promise<ImportResult> {
    const list = Array.from(files);
    const items: DocumentItem[] = [];
    const rejected: { name: string; reason: string }[] = [];

    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (!isSupportedImageFile(file)) {
        rejected.push({
          name: file.name || 'Unnamed file',
          reason: 'Unsupported format. Use JPG, PNG, WEBP, BMP, or TIFF.',
        });
        continue;
      }

      try {
        let baseCanvas: HTMLCanvasElement;
        if (isTiffFile(file)) {
          baseCanvas = await decodeTiffToCanvas(file);
        } else {
          const rawUrl = await readFileAsDataUrl(file);
          const img = await loadImageElement(rawUrl);
          baseCanvas = createScaledCanvas(img, MAX_DIMENSION);
        }

        // Ensure decoded TIFFs are also capped for memory safety
        const scaledCanvas =
          Math.max(baseCanvas.width, baseCanvas.height) > MAX_DIMENSION
            ? createScaledCanvas(baseCanvas, MAX_DIMENSION)
            : baseCanvas;

        const targetMime =
          file.type === 'image/jpeg' || file.type === 'image/jpg'
            ? 'image/jpeg'
            : 'image/png';
        const originalDataUrl = canvasToDataUrl(scaledCanvas, targetMime, 0.92);
        const thumbCanvas = createScaledCanvas(scaledCanvas, THUMB_MAX_DIM);
        const thumbnailDataUrl = canvasToDataUrl(thumbCanvas, 'image/jpeg', 0.8);

        items.push({
          id: generateId('doc'),
          name: file.name || `Image ${startingOrder + items.length + 1}.png`,
          mimeType: isTiffFile(file) ? 'image/png' : file.type || 'image/png',
          size: file.size,
          width: scaledCanvas.width,
          height: scaledCanvas.height,
          addedAt: Date.now(),
          order: startingOrder + items.length,
          originalDataUrl,
          thumbnailDataUrl,
          preprocessing: { ...DEFAULT_PREPROCESSING_OPTIONS },
          status: 'queued',
          progress: 0,
          includeInExport: true,
        });

        // Help browser reclaim canvas backing buffers promptly on large batches
        scaledCanvas.width = 0;
        scaledCanvas.height = 0;
        thumbCanvas.width = 0;
        thumbCanvas.height = 0;
      } catch (err) {
        rejected.push({
          name: file.name || 'Unnamed file',
          reason: err instanceof Error ? err.message : 'Failed to decode image.',
        });
      }
    }

    return { items, rejected };
  }

  static async importFromClipboardEvent(
    event: ClipboardEvent,
    startingOrder = 0
  ): Promise<ImportResult> {
    const items = event.clipboardData?.items;
    if (!items) return { items: [], rejected: [] };
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          const ext = item.type.split('/')[1] || 'png';
          files.push(
            new File([blob], `pasted-${Date.now()}-${i + 1}.${ext}`, {
              type: item.type,
            })
          );
        }
      }
    }
    if (files.length === 0) return { items: [], rejected: [] };
    return this.importFiles(files, startingOrder);
  }

  static async importFromNavigatorClipboard(startingOrder = 0): Promise<ImportResult> {
    if (!navigator.clipboard || !('read' in navigator.clipboard)) {
      throw new Error('Clipboard image reading is not supported in this browser. Press Ctrl+V / Cmd+V instead.');
    }
    const clipboardItems = await navigator.clipboard.read();
    const files: File[] = [];
    for (const clipItem of clipboardItems) {
      const imageType = clipItem.types.find((t) => t.startsWith('image/'));
      if (imageType) {
        const blob = await clipItem.getType(imageType);
        const ext = imageType.split('/')[1] || 'png';
        files.push(
          new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imageType })
        );
      }
    }
    if (files.length === 0) {
      throw new Error('No image found on the clipboard.');
    }
    return this.importFiles(files, startingOrder);
  }

  /**
   * Generates crisp, realistic sample documents on HTML5 Canvas so users can
   * test single-image OCR, bordered tables, and borderless tables offline instantly.
   */
  static async createSampleDocument(
    kind: 'invoice' | 'ledger' | 'report',
    startingOrder = 0
  ): Promise<DocumentItem> {
    const canvas = document.createElement('canvas');
    canvas.width = 1240;
    canvas.height = kind === 'invoice' ? 1480 : kind === 'ledger' ? 1180 : 1400;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let fileName = 'sample-invoice.png';

    if (kind === 'invoice') {
      fileName = 'northwind-invoice-2026.png';
      // Header
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 42px Arial, sans-serif';
      ctx.fillText('NORTHWIND LOGISTICS', 72, 108);
      ctx.font = '20px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('742 Harbor Avenue, Seattle, WA 98101', 72, 146);
      ctx.fillText('billing@northwindlogistics.example', 72, 178);

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.fillText('INVOICE', 960, 108);
      ctx.font = '20px Arial, sans-serif';
      ctx.fillText('Invoice No: INV-2026-0842', 880, 146);
      ctx.fillText('Date: 12/18/2026', 880, 178);
      ctx.fillText('Due Date: 01/17/2027', 880, 210);

      // Divider
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(72, 250);
      ctx.lineTo(1168, 250);
      ctx.stroke();

      // Bill to prose
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillText('Bill To:', 72, 304);
      ctx.font = '21px Arial, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.fillText('Meridian Hardware Co.', 72, 338);
      ctx.fillText('1480 Industrial Parkway, Portland, OR 97209', 72, 368);
      ctx.fillText('Reference: Quarterly Freight & Warehousing Settlement', 72, 412);

      // Bordered Table
      const tx = 72;
      const ty = 470;
      const colWidths = [150, 440, 130, 180, 196];
      const totalW = colWidths.reduce((a, b) => a + b, 0);
      const rowH = 68;
      const headers = ['SKU', 'Description', 'Qty', 'Unit Price', 'Line Total'];
      const rows = [
        ['FRT-104', 'Express Pallet Freight Zone 3', '12', '$145.00', '$1,740.00'],
        ['WH-209', 'Climate Controlled Storage Days', '30', '$42.50', '$1,275.00'],
        ['PKG-318', 'Reinforced Crate Packaging Kit', '18', '$28.00', '$504.00'],
        ['CUS-411', 'Export Customs Clearance Fee', '2', '$210.00', '$420.00'],
        ['INS-502', 'Cargo Transit Insurance Policy', '1', '$165.00', '$165.00'],
        ['HDL-607', 'Forklift Dock Handling Service', '6', '$65.00', '$390.00'],
      ];

      // Header row fill
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(tx, ty, totalW, rowH);

      // Grid lines
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      for (let r = 0; r <= rows.length + 1; r++) {
        const y = ty + r * rowH;
        ctx.beginPath();
        ctx.moveTo(tx, y);
        ctx.lineTo(tx + totalW, y);
        ctx.stroke();
      }
      let cx = tx;
      for (let c = 0; c <= colWidths.length; c++) {
        ctx.beginPath();
        ctx.moveTo(cx, ty);
        ctx.lineTo(cx, ty + (rows.length + 1) * rowH);
        ctx.stroke();
        cx += colWidths[c] || 0;
      }

      // Draw header text
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 21px Arial, sans-serif';
      cx = tx;
      headers.forEach((h, idx) => {
        ctx.fillText(h, cx + 16, ty + 42);
        cx += colWidths[idx];
      });

      // Draw rows
      ctx.font = '20px Arial, sans-serif';
      rows.forEach((row, rIdx) => {
        cx = tx;
        row.forEach((cell, cIdx) => {
          ctx.fillText(cell, cx + 16, ty + (rIdx + 1) * rowH + 42);
          cx += colWidths[cIdx];
        });
      });

      // Totals block
      const sumY = ty + (rows.length + 1) * rowH + 64;
      ctx.font = '22px Arial, sans-serif';
      ctx.fillText('Subtotal:', 830, sumY);
      ctx.fillText('$4,494.00', 1020, sumY);
      ctx.fillText('Sales Tax (8%):', 830, sumY + 42);
      ctx.fillText('$359.52', 1020, sumY + 42);
      ctx.font = 'bold 26px Arial, sans-serif';
      ctx.fillText('Total Due:', 830, sumY + 96);
      ctx.fillText('$4,853.52', 1015, sumY + 96);

      // Footer prose
      ctx.font = '19px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Payment Terms: Net 30 days from invoice date. Wire reference INV-2026-0842.', 72, 1260);
      ctx.fillText('Thank you for partnering with Northwind Logistics for Q4 shipments.', 72, 1296);
    } else if (kind === 'ledger') {
      fileName = 'quarterly-metrics-borderless.png';
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 38px Arial, sans-serif';
      ctx.fillText('Regional Performance Summary', 72, 108);
      ctx.font = '21px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Borderless tabular layout comparing regional revenue, units shipped, and margin.', 72, 152);

      // Borderless table (aligned whitespace columns, no vertical lines)
      const colsX = [72, 370, 590, 810, 1020];
      const headers = ['Region', 'Units Sold', 'Revenue', 'Cost', 'Margin'];
      const data = [
        ['North America', '14,820', '$428,900', '$261,400', '39.1%'],
        ['Western Europe', '11,240', '$336,150', '$214,800', '36.1%'],
        ['Asia Pacific', '16,590', '$472,300', '$298,200', '36.9%'],
        ['Latin America', '5,410', '$149,800', '$101,350', '32.3%'],
        ['Nordics', '3,980', '$128,640', '$77,190', '40.0%'],
        ['Middle East', '4,215', '$134,920', '$86,400', '36.0%'],
      ];

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 23px Arial, sans-serif';
      headers.forEach((h, i) => ctx.fillText(h, colsX[i], 260));

      ctx.font = '22px Arial, sans-serif';
      data.forEach((row, rIdx) => {
        const y = 334 + rIdx * 74;
        row.forEach((val, cIdx) => {
          ctx.fillText(val, colsX[cIdx], y);
        });
      });

      // Explanatory paragraph below
      ctx.font = '21px Arial, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.fillText('Notes on FY2026 Variance:', 72, 860);
      ctx.fillText('All figures are consolidated in USD before year-end FX adjustments.', 72, 900);
      ctx.fillText('Nordics achieved the highest operating margin following direct carrier routing.', 72, 938);
      ctx.fillText('Asia Pacific volume grew 18% driven by industrial distributor expansion.', 72, 976);
    } else {
      fileName = 'lab-inspection-multi-table.png';
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 36px Arial, sans-serif';
      ctx.fillText('Materials Quality Inspection Report', 72, 96);
      ctx.font = '20px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Batch ID: MAT-9921    Inspector: Elena Brooks    Date: 2026-12-10', 72, 136);

      ctx.font = '21px Arial, sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.fillText('1. Tensile & Hardness Measurements', 72, 206);

      const drawGrid = (
        x: number,
        y: number,
        widths: number[],
        headers: string[],
        rows: string[][]
      ) => {
        const totalW = widths.reduce((a, b) => a + b, 0);
        const rh = 62;
        ctx.fillStyle = '#F1F5F9';
        ctx.fillRect(x, y, totalW, rh);
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 2;
        for (let r = 0; r <= rows.length + 1; r++) {
          ctx.beginPath();
          ctx.moveTo(x, y + r * rh);
          ctx.lineTo(x + totalW, y + r * rh);
          ctx.stroke();
        }
        let cx = x;
        for (let c = 0; c <= widths.length; c++) {
          ctx.beginPath();
          ctx.moveTo(cx, y);
          ctx.lineTo(cx, y + (rows.length + 1) * rh);
          ctx.stroke();
          cx += widths[c] || 0;
        }
        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 20px Arial, sans-serif';
        cx = x;
        headers.forEach((h, i) => {
          ctx.fillText(h, cx + 14, y + 39);
          cx += widths[i];
        });
        ctx.font = '19px Arial, sans-serif';
        rows.forEach((row, r) => {
          cx = x;
          row.forEach((cell, c) => {
            ctx.fillText(cell, cx + 14, y + (r + 1) * rh + 39);
            cx += widths[c];
          });
        });
      };

      drawGrid(
        72,
        232,
        [180, 260, 220, 220, 210],
        ['Sample', 'Alloy Grade', 'Yield MPa', 'Hardness HV', 'Result'],
        [
          ['S-01', 'AL-6061-T6', '278', '106', 'Pass'],
          ['S-02', 'AL-6061-T6', '281', '108', 'Pass'],
          ['S-03', 'AL-7075-T6', '504', '175', 'Pass'],
          ['S-04', 'AL-5052-H32', '196', '68', 'Pass'],
        ]
      );

      ctx.font = '21px Arial, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.fillText('All tensile specimens exceeded minimum ASTM specifications.', 72, 610);
      ctx.fillText('2. Dimensional Tolerance Verification', 72, 690);

      drawGrid(
        72,
        720,
        [240, 220, 220, 210, 200],
        ['Feature', 'Nominal mm', 'Measured mm', 'Delta mm', 'Status'],
        [
          ['Outer Diameter', '48.00', '48.02', '+0.02', 'Pass'],
          ['Inner Bore', '24.00', '23.99', '-0.01', 'Pass'],
          ['Wall Thickness', '12.00', '12.01', '+0.01', 'Pass'],
          ['Flange Height', '6.50', '6.49', '-0.01', 'Pass'],
        ]
      );

      ctx.font = '20px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Calibration verified using certified micrometer kit MIC-44. Next audit: March 2027.', 72, 1120);
    }

    const originalDataUrl = canvas.toDataURL('image/png');
    const thumbCanvas = createScaledCanvas(canvas, THUMB_MAX_DIM);
    const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);

    const approxBytes = Math.round((originalDataUrl.length * 3) / 4);
    const item: DocumentItem = {
      id: generateId('doc'),
      name: fileName,
      mimeType: 'image/png',
      size: approxBytes,
      width: canvas.width,
      height: canvas.height,
      addedAt: Date.now(),
      order: startingOrder,
      originalDataUrl,
      thumbnailDataUrl,
      preprocessing: { ...DEFAULT_PREPROCESSING_OPTIONS },
      status: 'queued',
      progress: 0,
      includeInExport: true,
    };

    canvas.width = 0;
    canvas.height = 0;
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    return item;
  }
}
