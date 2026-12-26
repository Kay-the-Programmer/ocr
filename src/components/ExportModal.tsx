import {
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  Table2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { DocumentItem } from '../types/ocr';
import { CSVExportService } from '../services/CSVExportService';
import { DocumentExportService } from '../services/DocumentExportService';
import { PDFExportService } from '../services/PDFExportService';
import { SpreadsheetExportService } from '../services/SpreadsheetExportService';

interface ExportModalProps {
  sessionName: string;
  documents: DocumentItem[];
  onClose: () => void;
}

export function ExportModal({ sessionName, documents, onClose }: ExportModalProps) {
  const completedDocs = useMemo(
    () => documents.filter((d) => d.status === 'completed' && d.result),
    [documents]
  );

  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(() =>
    completedDocs.map((d) => d.id)
  );
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>(() =>
    completedDocs.flatMap((d) => d.result?.tables.map((t) => t.id) ?? [])
  );
  const [includeText, setIncludeText] = useState(true);
  const [includeTables, setIncludeTables] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [includeMetadata, setIncludeMetadata] = useState(true);

  // PDF config
  const [title, setTitle] = useState(sessionName || 'OptiTable Export');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [pageSize, setPageSize] = useState<'a4' | 'letter'>('a4');
  const [marginMm, setMarginMm] = useState(14);

  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(
    null
  );

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleTable = (id: string) => {
    setSelectedTableIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const totalSelectedTables = useMemo(
    () =>
      completedDocs
        .filter((d) => selectedDocIds.includes(d.id))
        .flatMap((d) => d.result?.tables ?? [])
        .filter((t) => selectedTableIds.includes(t.id)).length,
    [completedDocs, selectedDocIds, selectedTableIds]
  );

  const runExport = async (kind: 'pdf' | 'csv' | 'xlsx' | 'docx' | 'txt' | 'json') => {
    setBusy(kind);
    setFeedback(null);
    const selection = {
      documentIds: selectedDocIds,
      selectedTableIds,
      includeText,
      includeTables,
      includeImages,
      includeMetadata,
    };

    try {
      if (kind === 'pdf') {
        await PDFExportService.exportToPDF(completedDocs, {
          orientation,
          pageSize,
          marginMm,
          includeImages,
          includeText,
          includeTables,
          documentIds: selectedDocIds,
          selectedTableIds,
          title,
        });
      } else if (kind === 'csv') {
        CSVExportService.exportCombinedTables(completedDocs, selectedTableIds, title);
      } else if (kind === 'xlsx') {
        SpreadsheetExportService.exportTablesToXLSX(
          completedDocs,
          selectedTableIds,
          includeText,
          title
        );
      } else if (kind === 'docx') {
        await DocumentExportService.exportToDOCX(completedDocs, selection, title);
      } else if (kind === 'txt') {
        DocumentExportService.exportToTXT(completedDocs, selection, title);
      } else if (kind === 'json') {
        DocumentExportService.exportToJSON(completedDocs, selection, title);
      }
      setFeedback({ type: 'ok', msg: `Exported ${kind.toUpperCase()} file locally.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[90vh] sm:rounded-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4 dark:border-slate-800">
          <div>
            <h2
              id="export-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Export Extracted Results
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              All files are generated locally in your browser with no uploads
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5 sm:px-6 sm:py-5 sm:space-y-6">
          {/* Document Name & Content Toggles */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="export-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Export title / filename
              </label>
              <input
                id="export-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Include sections
              </span>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeText}
                    onChange={(e) => setIncludeText(e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Text</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeTables}
                    onChange={(e) => setIncludeTables(e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Tables</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeImages}
                    onChange={(e) => setIncludeImages(e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Images (PDF)</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeMetadata}
                    onChange={(e) => setIncludeMetadata(e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Metadata</span>
                </label>
              </div>
            </div>
          </div>

          {/* PDF Settings */}
          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              PDF Layout Settings
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="pdf-orient"
                  className="block text-xs text-slate-600 dark:text-slate-400"
                >
                  Orientation
                </label>
                <select
                  id="pdf-orient"
                  value={orientation}
                  onChange={(e) =>
                    setOrientation(e.target.value as 'portrait' | 'landscape')
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="pdf-size"
                  className="block text-xs text-slate-600 dark:text-slate-400"
                >
                  Page size
                </label>
                <select
                  id="pdf-size"
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="letter">Letter (8.5 × 11 in)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="pdf-margin"
                  className="block text-xs text-slate-600 dark:text-slate-400"
                >
                  Margins ({marginMm} mm)
                </label>
                <input
                  id="pdf-margin"
                  type="range"
                  min={8}
                  max={30}
                  value={marginMm}
                  onChange={(e) => setMarginMm(Number(e.target.value))}
                  className="mt-2.5 w-full accent-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Selective Documents & Tables */}
          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Select Documents &amp; Tables
              </h3>
              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {selectedDocIds.length} docs · {totalSelectedTables} tables
              </span>
            </div>

            {completedDocs.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                No completed OCR results available yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-200 border border-slate-200 rounded-lg dark:divide-slate-800 dark:border-slate-800">
                {completedDocs.map((doc) => {
                  const checked = selectedDocIds.includes(doc.id);
                  const tables = doc.result?.tables ?? [];
                  return (
                    <div key={doc.id} className="px-3.5 py-2.5">
                      <label className="flex items-center justify-between gap-3 text-sm">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDoc(doc.id)}
                            className="h-4 w-4 accent-blue-600"
                          />
                          <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {doc.name}
                          </span>
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {doc.result?.confidence ?? 0}% · {tables.length} table
                          {tables.length !== 1 ? 's' : ''}
                        </span>
                      </label>
                      {checked && tables.length > 0 && (
                        <div className="ml-6 mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                          {tables.map((t) => (
                            <label
                              key={t.id}
                              className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <input
                                type="checkbox"
                                checked={selectedTableIds.includes(t.id)}
                                onChange={() => toggleTable(t.id)}
                                className="h-3.5 w-3.5 accent-blue-600"
                              />
                              <span>
                                {t.name} ({t.rows.length}×{t.columnCount})
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {feedback && (
            <p
              className={`text-xs font-medium ${
                feedback.type === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {feedback.msg}
            </p>
          )}
        </div>

        {/* Format Action Buttons */}
        <div className="pb-safe border-t border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-6 sm:py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
            <button
              type="button"
              disabled={busy !== null || selectedDocIds.length === 0}
              onClick={() => runExport('pdf')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>{busy === 'pdf' ? 'Building…' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || totalSelectedTables === 0}
              onClick={() => runExport('xlsx')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span>{busy === 'xlsx' ? 'Building…' : 'Export XLSX'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || totalSelectedTables === 0}
              onClick={() => runExport('csv')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Table2 className="h-4 w-4 shrink-0" />
              <span>{busy === 'csv' ? 'Building…' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedDocIds.length === 0}
              onClick={() => runExport('docx')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <FileType2 className="h-4 w-4 shrink-0" />
              <span>{busy === 'docx' ? 'Building…' : 'Export DOCX'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedDocIds.length === 0}
              onClick={() => runExport('txt')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>Export TXT</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedDocIds.length === 0}
              onClick={() => runExport('json')}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <FileCode2 className="h-4 w-4 shrink-0" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
