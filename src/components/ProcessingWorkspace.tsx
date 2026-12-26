import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  DocumentItem,
  OCRConfig,
  OCRPageSegMode,
  SUPPORTED_LANGUAGES,
} from '../types/ocr';
import { BatchRunState } from '../services/BatchProcessingService';

interface ProcessingWorkspaceProps {
  documents: DocumentItem[];
  config: OCRConfig;
  batchState: BatchRunState;
  onUpdateConfig: (patch: Partial<OCRConfig>) => void;
  onStartBatch: () => void;
  onPauseBatch: () => void;
  onCancelBatch: () => void;
  onRetryFailed: () => void;
  onReprocessAll: () => void;
  onRetrySingle: (docId: string) => void;
  onViewResults: (docId?: string) => void;
  /** What comes after reading: the results, or the next step of an import. */
  resultsLabel?: string;
}

export function ProcessingWorkspace({
  documents,
  config,
  batchState,
  onUpdateConfig,
  onStartBatch,
  onPauseBatch,
  onCancelBatch,
  onRetryFailed,
  onReprocessAll,
  onRetrySingle,
  onViewResults,
  resultsLabel = 'Open Results',
}: ProcessingWorkspaceProps) {
  const isRunning = batchState === 'running';
  const completedCount = documents.filter((d) => d.status === 'completed').length;
  const failedCount = documents.filter((d) => d.status === 'failed').length;
  const pendingCount = documents.filter((d) => d.status !== 'completed').length;

  const overallProgress =
    documents.length > 0
      ? Math.round(
          documents.reduce((sum, d) => sum + (d.status === 'completed' ? 100 : d.progress), 0) /
            documents.length
        )
      : 0;

  const toggleLanguage = (code: string) => {
    const exists = config.languages.includes(code);
    if (exists && config.languages.length === 1) return; // Keep at least one language
    const next = exists
      ? config.languages.filter((c) => c !== code)
      : [...config.languages, code];
    onUpdateConfig({ languages: next });
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between sm:pb-6 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Processing Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure OCR language models and table detection, then run recognition locally in Web Workers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isRunning ? (
            <>
              {pendingCount > 0 ? (
                <button
                  type="button"
                  disabled={documents.length === 0}
                  onClick={onStartBatch}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:flex-none whitespace-nowrap"
                >
                  <Play className="h-4 w-4" />
                  <span>
                    {batchState === 'paused'
                      ? 'Resume Queue'
                      : `Start OCR (${pendingCount})`}
                  </span>
                </button>
              ) : documents.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onViewResults()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 sm:flex-none whitespace-nowrap"
                >
                  <span>{resultsLabel}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : null}

              {failedCount > 0 && (
                <button
                  type="button"
                  onClick={onRetryFailed}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry failed ({failedCount})</span>
                </button>
              )}

              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={onReprocessAll}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reprocess all</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onPauseBatch}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 sm:flex-none dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50 whitespace-nowrap"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={onCancelBatch}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 sm:flex-none dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-900/50 whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Split: Configuration + Queue */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Configuration Column */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              OCR Language Models
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Select one or more languages. Models download once and stay cached offline.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SUPPORTED_LANGUAGES.map((lang) => {
                const active = config.languages.includes(lang.code);
                return (
                  <button
                    key={lang.code}
                    type="button"
                    disabled={isRunning}
                    onClick={() => toggleLanguage(lang.code)}
                    className={`min-h-[38px] rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 sm:min-h-0 ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recognition &amp; Table Detection
            </h2>

            <div>
              <label
                htmlFor="psm-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Page layout mode
              </label>
              <select
                id="psm-select"
                disabled={isRunning}
                value={config.pageSegMode}
                onChange={(e) =>
                  onUpdateConfig({ pageSegMode: e.target.value as OCRPageSegMode })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="auto">Automatic page segmentation (recommended)</option>
                <option value="auto_osd">Automatic with orientation detection (OSD)</option>
                <option value="single_block">Single uniform block of text</option>
                <option value="single_column">Single column of variable sizes</option>
                <option value="sparse">Sparse text / receipts / forms</option>
              </select>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span>Auto-deskew tilted scans</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.autoDeskew}
                  onChange={(e) => onUpdateConfig({ autoDeskew: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span>Auto-boost low-contrast images</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.autoEnhanceLowContrast}
                  onChange={(e) =>
                    onUpdateConfig({ autoEnhanceLowContrast: e.target.checked })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-900 dark:text-slate-100">
                <span>Automatic table detection</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.autoDetectTables}
                  onChange={(e) =>
                    onUpdateConfig({ autoDetectTables: e.target.checked })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>

            {config.autoDetectTables && (
              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div>
                  <label
                    htmlFor="table-mode"
                    className="block text-xs text-slate-600 dark:text-slate-400"
                  >
                    Table strategy
                  </label>
                  <select
                    id="table-mode"
                    disabled={isRunning}
                    value={config.tableDetectionMode}
                    onChange={(e) =>
                      onUpdateConfig({
                        tableDetectionMode: e.target.value as
                          | 'hybrid'
                          | 'bordered'
                          | 'borderless',
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="hybrid">Hybrid (bordered + borderless)</option>
                    <option value="bordered">Bordered grids (ruling lines)</option>
                    <option value="borderless">Borderless (whitespace columns)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="table-sens"
                      className="text-slate-600 dark:text-slate-400"
                    >
                      Detection sensitivity
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {Math.round(config.tableSensitivity * 100)}%
                    </span>
                  </div>
                  <input
                    id="table-sens"
                    type="range"
                    disabled={isRunning}
                    min={0.3}
                    max={1}
                    step={0.05}
                    value={config.tableSensitivity}
                    onChange={(e) =>
                      onUpdateConfig({ tableSensitivity: Number(e.target.value) })
                    }
                    className="mt-1.5 w-full accent-blue-600"
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Queue Status Column */}
        <div className="space-y-4 lg:col-span-7">
          {/* Overall Progress */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Batch Progress
                </h2>
                <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {completedCount} of {documents.length} completed
                  {failedCount > 0 ? ` · ${failedCount} failed` : ''}
                  {batchState === 'paused' ? ' · Paused' : ''}
                  {batchState === 'cancelled' ? ' · Cancelled' : ''}
                </p>
              </div>
              <span className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {overallProgress}%
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${overallProgress / 100})` }}
              />
            </div>
          </div>

          {/* Individual Queue List */}
          {documents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/40">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Queue is empty
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Import images in the Upload Workspace to run batch OCR.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {documents.map((doc, idx) => (
                <div key={doc.id} className="p-4">
                  <div className="flex items-start gap-3.5">
                    <img
                      src={doc.thumbnailDataUrl}
                      alt={doc.name}
                      className="h-12 w-14 shrink-0 rounded-md border border-slate-200 bg-slate-100 object-cover dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {idx + 1}. {doc.name}
                          </p>
                          <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                            {doc.statusMessage ||
                              (doc.status === 'queued'
                                ? 'Waiting in queue'
                                : doc.status)}
                            {doc.result
                              ? ` · ${doc.result.confidence}% conf · ${doc.result.words.length} words`
                              : ''}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {doc.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => onViewResults(doc.id)}
                              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>View</span>
                            </button>
                          )}
                          {(doc.status === 'failed' || doc.status === 'cancelled') &&
                            !isRunning && (
                              <button
                                type="button"
                                onClick={() => onRetrySingle(doc.id)}
                                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Retry</span>
                              </button>
                            )}
                          <span className="w-10 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                            {doc.status === 'completed' ? 100 : doc.progress}%
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-transform duration-200 origin-left ${
                            doc.status === 'failed'
                              ? 'bg-red-500'
                              : doc.status === 'completed'
                              ? 'bg-emerald-600'
                              : 'bg-blue-600'
                          }`}
                          style={{
                            transform: `scaleX(${
                              (doc.status === 'completed' ? 100 : doc.progress) / 100
                            })`,
                          }}
                        />
                      </div>

                      {doc.error && (
                        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{doc.error}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
