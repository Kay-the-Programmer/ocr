import { createWorker, PSM, Worker } from 'tesseract.js';
import {
  OCRConfig,
  OCRLine,
  OCRPageSegMode,
  OCRWord,
} from '../types/ocr';

export interface OCRProgressUpdate {
  status: string;
  progress: number; // 0..1
}

export interface RawOCRPayload {
  text: string;
  paragraphs: string[];
  words: OCRWord[];
  lines: OCRLine[];
  confidence: number;
  processingTimeMs: number;
}

function mapPageSegMode(mode: OCRPageSegMode): PSM {
  switch (mode) {
    case 'auto_osd':
      return PSM.AUTO_OSD;
    case 'single_block':
      return PSM.SINGLE_BLOCK;
    case 'sparse':
      return PSM.SPARSE_TEXT;
    case 'single_column':
      return PSM.SINGLE_COLUMN;
    case 'auto':
    default:
      return PSM.AUTO;
  }
}

export class OCRService {
  private worker: Worker | null = null;
  private activeLang: string | null = null;
  private onProgress: ((update: OCRProgressUpdate) => void) | null = null;

  private async ensureWorker(
    langString: string,
    onProgress?: (update: OCRProgressUpdate) => void
  ): Promise<Worker> {
    this.onProgress = onProgress ?? null;

    if (this.worker && this.activeLang === langString) {
      return this.worker;
    }

    if (this.worker) {
      await this.terminate();
    }

    const worker = await createWorker(langString, 1, {
      // Our own copy (see vite.config.ts); only the language data comes from outside.
      workerPath: `${__OCR_PATH__}/worker.min.js`,
      corePath: __OCR_PATH__,
      workerBlobURL: false,
      logger: (msg) => {
        if (this.onProgress) {
          this.onProgress({
            status: msg.status || 'Recognizing',
            progress: typeof msg.progress === 'number' ? msg.progress : 0,
          });
        }
      },
    });

    this.worker = worker;
    this.activeLang = langString;
    return worker;
  }

  async recognize(
    source: HTMLCanvasElement | string,
    config: OCRConfig,
    onProgress?: (update: OCRProgressUpdate) => void
  ): Promise<RawOCRPayload> {
    const start = performance.now();
    const langString =
      config.languages.length > 0 ? config.languages.join('+') : 'eng';

    const worker = await this.ensureWorker(langString, onProgress);
    await worker.setParameters({
      tessedit_pageseg_mode: mapPageSegMode(config.pageSegMode),
      preserve_interword_spaces: '1',
    });

    const result = await worker.recognize(source, {}, {
      blocks: true,
      text: true,
    });

    const data = result.data;
    const words: OCRWord[] = [];
    const lines: OCRLine[] = [];
    const paragraphs: string[] = [];

    // Traverse blocks -> paragraphs -> lines -> words (Tesseract.js v6/v7 structure)
    const blocks = data.blocks ?? [];
    blocks.forEach((block, blockIndex) => {
      (block.paragraphs ?? []).forEach((para) => {
        const paraText = (para.text ?? '').trim();
        if (paraText) paragraphs.push(paraText);

        (para.lines ?? []).forEach((line) => {
          const lineIndex = lines.length;
          const lineWords: OCRWord[] = [];
          (line.words ?? []).forEach((w) => {
            const cleaned = (w.text ?? '').trim();
            if (!cleaned) return;
            const ocrWord: OCRWord = {
              text: cleaned,
              confidence: Math.round(w.confidence ?? 0),
              bbox: {
                x0: w.bbox.x0,
                y0: w.bbox.y0,
                x1: w.bbox.x1,
                y1: w.bbox.y1,
              },
              lineIndex,
              blockIndex,
            };
            lineWords.push(ocrWord);
            words.push(ocrWord);
          });

          if (lineWords.length > 0) {
            lines.push({
              text: (line.text ?? '').trim(),
              confidence: Math.round(line.confidence ?? 0),
              bbox: {
                x0: line.bbox.x0,
                y0: line.bbox.y0,
                x1: line.bbox.x1,
                y1: line.bbox.y1,
              },
              words: lineWords,
            });
          }
        });
      });
    });

    const rawText = (data.text ?? '').trim();
    const fallbackParagraphs =
      paragraphs.length > 0
        ? paragraphs
        : rawText
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean);

    const avgWordConf =
      words.length > 0
        ? Math.round(words.reduce((s, w) => s + w.confidence, 0) / words.length)
        : Math.round(data.confidence ?? 0);

    return {
      text: rawText,
      paragraphs: fallbackParagraphs,
      words,
      lines,
      confidence: avgWordConf,
      processingTimeMs: Math.round(performance.now() - start),
    };
  }

  /** Words of a small picture: one column of a table, or a page to see which way up it is. */
  async readWords(source: HTMLCanvasElement, config: OCRConfig, wholePage = false): Promise<Pick<OCRWord, 'text' | 'confidence' | 'bbox'>[]> {
    const worker = await this.ensureWorker(config.languages.length > 0 ? config.languages.join('+') : 'eng');
    await worker.setParameters({
      tessedit_pageseg_mode: wholePage ? PSM.AUTO : PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
    });
    const { data } = await worker.recognize(source, {}, { blocks: true, text: false });
    return (data.blocks ?? [])
      .flatMap((b) => b.paragraphs ?? [])
      .flatMap((p) => p.lines ?? [])
      .flatMap((l) => l.words ?? [])
      .map((w) => ({ text: (w.text ?? '').trim(), confidence: Math.round(w.confidence ?? 0), bbox: { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 } }))
      .filter((w) => w.text);
  }

  async terminate(): Promise<void> {
    if (this.worker) {
      const w = this.worker;
      this.worker = null;
      this.activeLang = null;
      try {
        await w.terminate();
      } catch {
        // Ignore termination race conditions
      }
    }
  }
}

export const sharedOCRService = new OCRService();
