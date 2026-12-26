import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Camera,
  ClipboardPaste,
  FileSpreadsheet,
  GripVertical,
  ImagePlus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { DocumentItem, PreprocessingOptions } from '../types/ocr';
import {
  ImageImportService,
  formatFileSize,
} from '../services/ImageImportService';
import { SourceTableService } from '../services/import/SourceTableService';

const ImagePreprocessingModal = lazy(() =>
  import('./ImagePreprocessingModal').then((m) => ({
    default: m.ImagePreprocessingModal,
  }))
);

interface UploadWorkspaceProps {
  sessionName: string;
  documents: DocumentItem[];
  onRenameSession: (name: string) => void;
  onAddDocuments: (docs: DocumentItem[]) => void;
  onRemoveDocument: (id: string) => void;
  onClearBatch: () => void;
  onReorderDocuments: (fromIndex: number, toIndex: number) => void;
  onUpdatePreprocessing: (
    id: string,
    opts: PreprocessingOptions,
    previewUrl?: string,
    thumbUrl?: string
  ) => void;
  onApplyPreprocessingAll: (opts: PreprocessingOptions) => void;
  onProceedToProcessing: () => void;
  onLoadSample: (kind: 'invoice' | 'ledger' | 'report') => void;
  /** Accept Excel and CSV files too. Product imports use this. */
  spreadsheets?: {
    names: { id: string; name: string }[];
    onAdd: (files: File[]) => Promise<void>;
    onRemove: (id: string) => void;
  };
  proceedLabel?: string;
}

const STATUS_LABELS: Record<DocumentItem['status'], string> = {
  queued: 'Ready',
  preprocessing: 'Preprocessing',
  ocr: 'Recognizing',
  detecting_tables: 'Detecting tables',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function UploadWorkspace({
  sessionName,
  documents,
  onRenameSession,
  onAddDocuments,
  onRemoveDocument,
  onClearBatch,
  onReorderDocuments,
  onUpdatePreprocessing,
  onApplyPreprocessingAll,
  onProceedToProcessing,
  onLoadSample,
  spreadsheets,
  proceedLabel = 'Configure & Process',
}: UploadWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'err'; msg: string } | null>(
    null
  );
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const editingDoc = documents.find((d) => d.id === editingDocId) ?? null;

  const handleImportFiles = async (chosen: FileList | File[]) => {
    if (!chosen || chosen.length === 0) return;
    let files = Array.from(chosen);
    setImporting(true);
    setNotice(null);
    try {
      if (spreadsheets) {
        const sheets = files.filter((f) => SourceTableService.isSpreadsheet(f));
        files = files.filter((f) => !sheets.includes(f));
        if (sheets.length > 0) await spreadsheets.onAdd(sheets);
        if (files.length === 0) return;
      }
      const { items, rejected } = await ImageImportService.importFiles(
        files,
        documents.length
      );
      if (items.length > 0) {
        onAddDocuments(items);
      }
      if (rejected.length > 0) {
        setNotice({
          type: 'err',
          msg: `Skipped ${rejected.length} file${rejected.length > 1 ? 's' : ''}: ${rejected[0].name} — ${rejected[0].reason}`,
        });
      } else if (items.length > 0) {
        setNotice({
          type: 'info',
          msg: `Imported ${items.length} image${items.length > 1 ? 's' : ''} locally.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to import images.',
      });
    } finally {
      setImporting(false);
    }
  };

  // Global clipboard paste handler while in Upload Workspace
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const result = await ImageImportService.importFromClipboardEvent(
        e,
        documents.length
      );
      if (result.items.length > 0) {
        e.preventDefault();
        onAddDocuments(result.items);
        setNotice({
          type: 'info',
          msg: `Pasted ${result.items.length} image${result.items.length > 1 ? 's' : ''} from clipboard.`,
        });
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [documents.length, onAddDocuments]);

  const handlePasteButton = async () => {
    setNotice(null);
    try {
      const result = await ImageImportService.importFromNavigatorClipboard(
        documents.length
      );
      if (result.items.length > 0) {
        onAddDocuments(result.items);
        setNotice({
          type: 'info',
          msg: `Pasted ${result.items.length} image${result.items.length > 1 ? 's' : ''} from clipboard.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        msg:
          err instanceof Error
            ? err.message
            : 'Press Ctrl+V / Cmd+V to paste an image.',
      });
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
      {/* Header Row */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between sm:pb-6 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <label
            htmlFor="session-name-input"
            className="text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            Session name
          </label>
          <input
            id="session-name-input"
            type="text"
            value={sessionName}
            onChange={(e) => onRenameSession(e.target.value)}
            className="mt-1 block w-full max-w-md rounded-lg border border-transparent bg-transparent px-2 py-1 -ml-2 text-xl font-bold tracking-tight text-slate-900 transition-colors hover:border-slate-300 focus:border-blue-600 focus:bg-white focus:outline-none sm:text-2xl dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-900"
          />
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {documents.length > 0 && (
            <button
              type="button"
              onClick={onClearBatch}
              className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:flex-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Clear batch
            </button>
          )}
          <button
            type="button"
            disabled={documents.length === 0 && !spreadsheets?.names.length}
            onClick={onProceedToProcessing}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:flex-none whitespace-nowrap"
          >
            <span>{proceedLabel}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files) handleImportFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
          dragOver
            ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
            : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900/60 dark:hover:border-slate-600'
        }`}
      >
        <ImagePlus className="h-8 w-8 text-slate-400 dark:text-slate-500" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          {spreadsheets ? 'Drop photos of your stock book here, or a spreadsheet' : 'Drop document images here to import locally'}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {spreadsheets
            ? 'JPG, PNG, WEBP, BMP, TIFF, XLSX, XLS, CSV · Photos stay on this device'
            : 'Supports JPG, PNG, WEBP, BMP, and TIFF · Paste with Ctrl+V / Cmd+V · Images stay on this device'}
        </p>

        <div className="mt-5 grid w-full max-w-md grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap sm:items-center sm:justify-center">
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 sm:col-span-1 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <ImagePlus className="h-4 w-4" />
            <span>{importing ? 'Importing…' : spreadsheets ? 'Select photos or files' : 'Select images'}</span>
          </button>
          <button
            type="button"
            onClick={handlePasteButton}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ClipboardPaste className="h-4 w-4" />
            <span>Paste</span>
          </button>
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Camera className="h-4 w-4" />
            <span>Camera</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={`image/jpeg,image/png,image/webp,image/bmp,image/tiff,.tif,.tiff${spreadsheets ? ',.xlsx,.xls,.csv,.tsv,.ods' : ''}`}
          onChange={(e) => {
            if (e.target.files) handleImportFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            if (e.target.files) handleImportFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {notice && (
        <p
          role="status"
          className={`text-xs font-medium ${
            notice.type === 'err'
              ? 'text-red-700 dark:text-red-400'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {notice.msg}
        </p>
      )}

      {spreadsheets && spreadsheets.names.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {spreadsheets.names.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-1 pl-4 pr-2 text-sm">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate text-slate-900 dark:text-slate-100">{s.name}</span>
              <button
                type="button"
                onClick={() => spreadsheets.onRemove(s.id)}
                aria-label={`Remove ${s.name}`}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Gallery */}
      {documents.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>No images queued yet. Need a quick test file?</span>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onLoadSample('invoice')}
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Add sample invoice
            </button>
            <button
              type="button"
              onClick={() => onLoadSample('ledger')}
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Add borderless table
            </button>
            <button
              type="button"
              onClick={() => onLoadSample('report')}
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Add multi-table report
            </button>
          </div>
        </div>
      ) : (
        <section>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Imported batch ({documents.length} image{documents.length !== 1 ? 's' : ''})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Drag cards or use arrows to reorder processing sequence
            </span>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {documents.map((doc, idx) => {
              const hasEdits =
                doc.preprocessing.rotation !== 0 ||
                doc.preprocessing.fineAngle !== 0 ||
                doc.preprocessing.crop !== null ||
                doc.preprocessing.grayscale ||
                doc.preprocessing.binarize ||
                doc.preprocessing.noiseReduction ||
                doc.preprocessing.sharpen ||
                doc.preprocessing.contrast !== 0 ||
                doc.preprocessing.brightness !== 0;

              return (
                <div
                  key={doc.id}
                  draggable
                  onDragStart={() => setDraggedIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedIndex !== null && draggedIndex !== idx) {
                      onReorderDocuments(draggedIndex, idx);
                    }
                    setDraggedIndex(null);
                  }}
                  onDragEnd={() => setDraggedIndex(null)}
                  className={`flex flex-col overflow-hidden rounded-xl border bg-white transition-colors dark:bg-slate-900 ${
                    draggedIndex === idx
                      ? 'border-blue-500 opacity-70'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-950">
                    <img
                      src={doc.processedThumbnailDataUrl || doc.thumbnailDataUrl}
                      alt={doc.name}
                      loading="lazy"
                      className="h-full w-full object-contain p-2"
                    />
                    <span
                      title="Drag to reorder"
                      className="absolute left-2 top-2 inline-flex cursor-grab items-center rounded-md bg-white/90 px-1.5 py-1 text-[11px] font-mono font-medium tabular-nums text-slate-700 shadow-xs dark:bg-slate-900/90 dark:text-slate-200"
                    >
                      <GripVertical className="h-3 w-3 mr-0.5 text-slate-400" />
                      {idx + 1}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <p
                        title={doc.name}
                        className="truncate text-sm font-medium text-slate-900 dark:text-slate-100"
                      >
                        {doc.name}
                      </p>
                      <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {formatFileSize(doc.size)} · {doc.width}×{doc.height} ·{' '}
                        <span
                          className={
                            doc.status === 'failed'
                              ? 'font-medium text-red-600 dark:text-red-400'
                              : doc.status === 'completed'
                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                              : ''
                          }
                        >
                          {STATUS_LABELS[doc.status]}
                        </span>
                      </p>
                      {hasEdits && (
                        <p className="mt-1 text-[11px] text-blue-600 dark:text-blue-400">
                          Preprocessing adjustments active
                        </p>
                      )}
                    </div>

                    <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setEditingDocId(doc.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Adjust / Crop</span>
                      </button>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onReorderDocuments(idx, idx - 1)}
                          aria-label={`Move ${doc.name} earlier`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30 sm:min-h-0 sm:min-w-0 sm:p-1.5 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === documents.length - 1}
                          onClick={() => onReorderDocuments(idx, idx + 1)}
                          aria-label={`Move ${doc.name} later`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30 sm:min-h-0 sm:min-w-0 sm:p-1.5 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveDocument(doc.id)}
                          aria-label={`Remove ${doc.name}`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 sm:min-h-0 sm:min-w-0 sm:p-1.5 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {editingDoc && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 text-sm font-medium text-white backdrop-blur-xs">
              Loading preprocessing editor…
            </div>
          }
        >
          <ImagePreprocessingModal
            document={editingDoc}
            batchCount={documents.length}
            onClose={() => setEditingDocId(null)}
            onApply={(opts, previewUrl, thumbUrl) => {
              onUpdatePreprocessing(editingDoc.id, opts, previewUrl, thumbUrl);
              setEditingDocId(null);
            }}
            onApplyAll={(opts) => {
              onApplyPreprocessingAll(opts);
              setEditingDocId(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
