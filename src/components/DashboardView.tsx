import {
  ArrowRight,
  FileSpreadsheet,
  PackagePlus,
  Plus,
} from 'lucide-react';
import { SessionSummary } from '../types/ocr';
import { SessionList } from './SessionList';

interface DashboardViewProps {
  sessions: SessionSummary[];
  onNewSession: () => void;
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onImportSession: (id: string) => void;
  onImportProducts: () => void;
  onLoadSample: (kind: 'invoice' | 'ledger' | 'report') => void;
  loadingSample: string | null;
}

export function DashboardView({
  sessions,
  onNewSession,
  onOpenSession,
  onDeleteSession,
  onImportSession,
  onImportProducts,
  onLoadSample,
  loadingSample,
}: DashboardViewProps) {
  const totalDocs = sessions.reduce((s, x) => s + x.completedCount, 0);
  const totalTables = sessions.reduce((s, x) => s + x.tableCount, 0);
  const totalWords = sessions.reduce((s, x) => s + x.wordCount, 0);
  const confSessions = sessions.filter((s) => s.avgConfidence > 0);
  const avgConfidence = confSessions.length
    ? Math.round(
        confSessions.reduce((s, x) => s + x.avgConfidence, 0) / confSessions.length
      )
    : 0;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-5 sm:space-y-10 sm:px-6 sm:py-8">
      {/* Intro & Primary Action */}
      <section className="flex flex-col gap-5 border-b border-slate-200 pb-6 sm:gap-6 sm:pb-8 md:flex-row md:items-end md:justify-between dark:border-slate-800">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
            From stock book to shop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:mt-2.5 dark:text-slate-400">
            Photograph your records and turn them into tables you can edit,
            export, or import into SalePilot. Photos are read on this device and
            never uploaded; only the products you approve are sent to your shop.
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2.5">
          <button
            type="button"
            onClick={onImportProducts}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 active:scale-[0.99] whitespace-nowrap"
          >
            <PackagePlus className="h-4 w-4" />
            <span>Import Products to SalePilot</span>
          </button>
          <button
            type="button"
            onClick={onNewSession}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New OCR Session</span>
          </button>
        </div>
      </section>

      {/* Summary Metrics (real IndexedDB counts, unboxed hairline rhythm) */}
      <section aria-label="Local processing statistics">
        <div className="grid grid-cols-2 gap-6 border-b border-slate-200 pb-8 lg:grid-cols-4 dark:border-slate-800">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Saved sessions
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {sessions.length}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Documents processed
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {totalDocs}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tables extracted
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {totalTables}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Words recognized
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {totalWords.toLocaleString()}
              {avgConfidence > 0 && (
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                  {avgConfidence}% avg
                </span>
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Try Sample Documents */}
      <section>
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Test with a sample document
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Generated locally in browser
          </span>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {[
            {
              kind: 'invoice' as const,
              title: 'Bordered Invoice',
              meta: 'Grid lines · 5 columns · 7 rows',
              desc: 'Test ruling-line table detection, currency columns, and surrounding billing prose.',
            },
            {
              kind: 'ledger' as const,
              title: 'Borderless Summary',
              meta: 'Whitespace aligned · 5 columns',
              desc: 'Test column-valley clustering on tabular data with no visible vertical borders.',
            },
            {
              kind: 'report' as const,
              title: 'Multi-Table Inspection',
              meta: 'Two stacked tables · Mixed text',
              desc: 'Test multi-table segmentation, separating prose sections from both data grids.',
            },
          ].map((sample) => (
            <button
              key={sample.kind}
              type="button"
              disabled={loadingSample !== null}
              onClick={() => onLoadSample(sample.kind)}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-500/60 hover:bg-slate-50/70 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/50 dark:hover:bg-slate-800/60"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {sample.meta}
                </p>
                <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {sample.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {sample.desc}
                </p>
              </div>
              <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
                <span>
                  {loadingSample === sample.kind
                    ? 'Preparing sample…'
                    : 'Load sample into session'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Local Sessions */}
      <section>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Recent sessions
        </h2>

        {sessions.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/50">
            <FileSpreadsheet className="h-8 w-8 text-slate-400 dark:text-slate-500" />
            <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
              No saved sessions yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              Start a new OCR session or load a sample document above. Sessions
              are stored privately in your browser’s IndexedDB storage.
            </p>
          </div>
        ) : (
          <SessionList sessions={sessions} onOpen={onOpenSession} onDelete={onDeleteSession} onImport={onImportSession} />
        )}
      </section>
    </div>
  );
}
