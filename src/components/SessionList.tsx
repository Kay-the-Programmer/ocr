import { FolderOpen, PackagePlus, Trash2 } from 'lucide-react';
import { SessionSummary } from '../types/ocr';

/** Saved OCR sessions, on the dashboard and under Extracted Documents. */
export function SessionList({ sessions, onOpen, onDelete, onImport }: {
  sessions: SessionSummary[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: (id: string) => void;
}) {
  return (
    <>
      {/* Mobile Stacked Session Rows */}
      <div className="mt-4 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white md:hidden dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {sessions.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-2 px-4 py-3.5">
            <button
              type="button"
              onClick={() => onOpen(s.id)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                {s.name}
              </p>
              <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {s.completedCount}/{s.documentCount} imgs · {s.tableCount} tbl · {s.wordCount.toLocaleString()} words
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                {new Date(s.updatedAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
                {s.avgConfidence > 0 ? ` · ${s.avgConfidence}% conf` : ''}
              </p>
            </button>
            {s.completedCount > 0 && (
              <button
                type="button"
                onClick={() => onImport(s.id)}
                aria-label={`Import products from ${s.name}`}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
              >
                <PackagePlus className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onDelete(s.id)}
              aria-label={`Delete session ${s.name}`}
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Desktop Table */}
      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Session</th>
              <th className="px-4 py-3 text-right">Images</th>
              <th className="px-4 py-3 text-right">Tables</th>
              <th className="px-4 py-3 text-right">Words</th>
              <th className="px-4 py-3 text-right">Updated</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {sessions.map((s) => (
              <tr
                key={s.id}
                className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onOpen(s.id)}
                    className="font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                  >
                    {s.name}
                  </button>
                  {s.avgConfidence > 0 && (
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      · {s.avgConfidence}% confidence
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  {s.completedCount}/{s.documentCount}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  {s.tableCount}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  {s.wordCount.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {new Date(s.updatedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onOpen(s.id)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Open</span>
                    </button>
                      {s.completedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onImport(s.id)}
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                        >
                          <PackagePlus className="h-3.5 w-3.5" />
                          <span>Import products</span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => onDelete(s.id)}
                      aria-label={`Delete session ${s.name}`}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
