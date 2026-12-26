import {
  DocumentItem,
  OCRConfig,
  OCRResult,
} from '../types/ocr';
import { ImagePreprocessingService } from './ImagePreprocessingService';
import { OCRService, RawOCRPayload } from './OCRService';
import { quarterTurns, readRuledPage, RuledPage } from './RuledPageReader';
import { TableDetectionService, withoutRulingLines } from './TableDetectionService';

export interface BatchCallbacks {
  onDocumentUpdate: (docId: string, patch: Partial<DocumentItem>) => void;
  onBatchStateChange: (state: BatchRunState) => void;
}

export type BatchRunState = 'idle' | 'running' | 'paused' | 'cancelled' | 'completed';

/** Puts the lines of the tables after the text that was read around them. */
function addRuled(raw: RawOCRPayload, ruled: RuledPage): void {
  raw.words = raw.words.filter((w) => w.confidence >= 30);
  const first = raw.lines.length;
  const lines = ruled.tables.flatMap((t) =>
    t.rows.map((row) => {
      const words = ruled.words.filter((w) => row.some((c) => c.bbox === w.bbox));
      const at = (k: 'x0' | 'y0' | 'x1' | 'y1') => row.map((c) => c.bbox![k]);
      return {
        text: words.map((w) => w.text).join('  '),
        confidence: Math.round(words.reduce((n, w) => n + w.confidence, 0) / Math.max(1, words.length)),
        bbox: { x0: Math.min(...at('x0')), y0: Math.min(...at('y0')), x1: Math.max(...at('x1')), y1: Math.max(...at('y1')) },
        words,
      };
    })
  );
  lines.forEach((l, i) => l.words.forEach((w) => (w.lineIndex = first + i)));
  raw.lines.push(...lines);
  raw.words.push(...ruled.words);
  const text = lines.map((l) => l.text).join('\n');
  raw.paragraphs.push(text);
  raw.text = [raw.text, text].filter(Boolean).join('\n\n');
  raw.confidence = Math.round(raw.words.reduce((n, w) => n + w.confidence, 0) / Math.max(1, raw.words.length));
}

export class BatchProcessingService {
  private ocrService = new OCRService();
  private state: BatchRunState = 'idle';
  private pauseRequested = false;
  private cancelRequested = false;

  getState(): BatchRunState {
    return this.state;
  }

  pause(): void {
    if (this.state === 'running') {
      this.pauseRequested = true;
    }
  }

  async cancel(): Promise<void> {
    this.cancelRequested = true;
    this.pauseRequested = false;
    this.state = 'cancelled';
    await this.ocrService.terminate();
  }

  async processQueue(
    documents: DocumentItem[],
    config: OCRConfig,
    callbacks: BatchCallbacks,
    onlyIds?: string[]
  ): Promise<void> {
    this.pauseRequested = false;
    this.cancelRequested = false;
    this.state = 'running';
    callbacks.onBatchStateChange('running');

    const targets = onlyIds
      ? documents.filter((d) => onlyIds.includes(d.id))
      : documents.filter((d) => d.status !== 'completed');

    let lastTurn = 0;
    for (const doc of targets) {
      if (this.cancelRequested) {
        callbacks.onDocumentUpdate(doc.id, {
          status: 'cancelled',
          progress: 0,
          statusMessage: 'Cancelled',
        });
        continue;
      }

      if (this.pauseRequested) {
        this.state = 'paused';
        callbacks.onBatchStateChange('paused');
        return;
      }

      try {
        // Step 1: Preprocessing
        callbacks.onDocumentUpdate(doc.id, {
          status: 'preprocessing',
          progress: 8,
          statusMessage: 'Preprocessing image…',
          error: undefined,
        });

        const prepare = (rotation: number) =>
          ImagePreprocessingService.processImage(
            doc.originalDataUrl,
            { ...doc.preprocessing, rotation },
            {
              autoDeskew: config.autoDeskew,
              autoEnhanceLowContrast: config.autoEnhanceLowContrast,
            }
          );
        let processed = await prepare(doc.preprocessing.rotation);

        // Straightening a photo includes turning it the right way up, unless
        // the user has turned or cropped it already.
        if (config.autoDeskew && doc.preprocessing.rotation === 0 && !doc.preprocessing.crop && !this.cancelRequested) {
          callbacks.onDocumentUpdate(doc.id, { progress: 12, statusMessage: 'Checking which way up…' });
          const turn = await quarterTurns(processed.canvas, (c) => this.ocrService.readWords(c, config, true), lastTurn);
          lastTurn = turn;
          if (turn > 0) {
            processed.canvas.width = 0;
            processed.canvas.height = 0;
            processed = await prepare(turn * 90);
            callbacks.onDocumentUpdate(doc.id, { preprocessing: { ...doc.preprocessing, rotation: turn * 90 } });
          }
        }

        if (this.cancelRequested) {
          processed.canvas.width = 0;
          processed.canvas.height = 0;
          callbacks.onDocumentUpdate(doc.id, {
            status: 'cancelled',
            progress: 0,
            statusMessage: 'Cancelled',
          });
          continue;
        }

        // Step 2: OCR recognition
        callbacks.onDocumentUpdate(doc.id, {
          status: 'ocr',
          progress: 18,
          statusMessage: `Loading ${config.languages.join('+')} OCR model…`,
          processedDataUrl: processed.dataUrl,
        });

        // On a photo the lines of a table slope and bend, so it is flattened
        // and read cell by cell; only what is around it is read as a page.
        const ruled =
          config.autoDetectTables && config.autoDeskew && config.tableDetectionMode !== 'borderless'
            ? await readRuledPage(processed.canvas, (c) => this.ocrService.readWords(c, config))
            : null;

        // Other ruled pages are read from a copy without the lines, which
        // otherwise hide words. Table detection still gets the original.
        const unruled = ruled ? ruled.rest : config.autoDetectTables
          ? withoutRulingLines(processed.canvas, config.tableSensitivity)
          : null;
        const raw = await this.ocrService.recognize(
          unruled ?? processed.canvas,
          config,
          (update) => {
            if (this.cancelRequested) return;
            const scaled = Math.min(82, Math.round(18 + update.progress * 64));
            const label =
              update.status === 'recognizing text'
                ? 'Recognizing text…'
                : update.status === 'loading language traineddata'
                ? 'Caching language model…'
                : update.status.charAt(0).toUpperCase() + update.status.slice(1) + '…';
            callbacks.onDocumentUpdate(doc.id, {
              progress: scaled,
              statusMessage: label,
            });
          }
        );

        if (this.cancelRequested) {
          processed.canvas.width = 0;
          processed.canvas.height = 0;
          callbacks.onDocumentUpdate(doc.id, {
            status: 'cancelled',
            progress: 0,
            statusMessage: 'Cancelled',
          });
          continue;
        }

        // Step 3: Table detection & structural reconstruction
        let tables = [] as OCRResult['tables'];
        let nonTableText = raw.text;

        if (ruled) {
          tables = ruled.tables;
        } else if (config.autoDetectTables) {
          callbacks.onDocumentUpdate(doc.id, {
            status: 'detecting_tables',
            progress: 88,
            statusMessage: 'Detecting tables and columns…',
          });

          const detected = TableDetectionService.detectTables(
            processed.canvas,
            raw.words,
            {
              mode: config.tableDetectionMode,
              sensitivity: config.tableSensitivity,
              minRows: config.minTableRows,
              minCols: config.minTableCols,
            }
          );
          tables = detected.tables;
          nonTableText = detected.nonTableText || raw.text;
        }
        if (ruled) addRuled(raw, ruled);

        // Release temporary canvas memory immediately
        if (unruled) {
          unruled.width = 0;
          unruled.height = 0;
        }
        processed.canvas.width = 0;
        processed.canvas.height = 0;

        const warnings: string[] = [];
        if (raw.confidence < 60 && raw.words.length > 0) {
          warnings.push(
            'Low recognition confidence. Try enabling grayscale, contrast boost, or adaptive binarization.'
          );
        }
        if (raw.words.length === 0) {
          warnings.push(
            'No text detected. Check orientation, cropping, or image legibility.'
          );
        }

        const result: OCRResult = {
          rawText: raw.text,
          editedText: raw.text,
          paragraphs: raw.paragraphs,
          words: raw.words,
          lines: raw.lines,
          confidence: raw.confidence,
          language: config.languages.join('+'),
          processingTimeMs: raw.processingTimeMs,
          imageWidth: processed.width,
          imageHeight: processed.height,
          tables,
          nonTableText,
          warnings,
        };

        callbacks.onDocumentUpdate(doc.id, {
          status: 'completed',
          progress: 100,
          statusMessage:
            tables.length > 0
              ? `Done · ${tables.length} table${tables.length > 1 ? 's' : ''}`
              : 'Done',
          result,
        });
      } catch (err) {
        if (this.cancelRequested) {
          callbacks.onDocumentUpdate(doc.id, {
            status: 'cancelled',
            progress: 0,
            statusMessage: 'Cancelled',
          });
          continue;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Unexpected error during OCR processing.';
        callbacks.onDocumentUpdate(doc.id, {
          status: 'failed',
          progress: 0,
          statusMessage: 'Failed',
          error: navigator.onLine
            ? message
            : `${message} (Language model may not be cached for offline use yet.)`,
        });
      }
    }

    if (this.cancelRequested) {
      this.state = 'cancelled';
      callbacks.onBatchStateChange('cancelled');
    } else if (this.pauseRequested) {
      this.state = 'paused';
      callbacks.onBatchStateChange('paused');
    } else {
      this.state = 'completed';
      callbacks.onBatchStateChange('completed');
    }
  }

  async dispose(): Promise<void> {
    await this.ocrService.terminate();
  }
}
