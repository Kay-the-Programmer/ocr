import { FIELD_LABELS, ImportJob, PRODUCT_FIELDS, ProductField, SourceTable } from '../../types/import';
import { ColumnMappingService } from '../../services/import/ColumnMappingService';
import { Notice, card, muted, plural } from './ui';

export function MappingStage({ job, tables, onChange, locked }: {
  job: ImportJob; tables: SourceTable[]; onChange: (patch: Partial<ImportJob>) => void; locked: boolean;
}) {
  const source = new Map(tables.map((t) => [t.id, t.source]));
  const guesses = job.layouts.some((l) => l.guessed.some((g, c) => g && l.mapping[c]));

  return (
    <div className="space-y-5">
      {locked && <Notice>Some products from this import are already in the shop, so its columns can no longer be changed.</Notice>}
      {guesses && !locked && (
        <Notice tone="warn">Some columns had no clear heading, so we suggested what they are. Check the ones marked “Check this”.</Notice>
      )}
      {job.layouts.map((layout, i) => {
        const pages = [...new Set(layout.tables.map((t) => source.get(t.tableId)).filter(Boolean))];
        const named = layout.mapping.includes('name');
        return (
          <section key={layout.id} className={`${card} overflow-hidden`}>
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {job.layouts.length > 1 ? `Table ${i + 1}: ` : ''}{pages.slice(0, 4).join(', ')}{pages.length > 4 ? ` and ${pages.length - 4} more` : ''}
              </h2>
              {named
                ? <p className={`mt-0.5 ${muted}`}>{layout.tables.length > 1 ? `${plural(layout.tables.length, 'table')} laid out this way. Set it once for all of them.` : 'Choose what each column holds.'}</p>
                : <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">Left out for now. Choose which column holds the product name to include it.</p>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    {layout.headers.map((h, c) => {
                      const check = layout.guessed[c] && layout.mapping[c];
                      return (
                        <th key={c} className="min-w-[150px] border-b border-r border-slate-200 bg-slate-50 p-2.5 align-top font-normal last:border-r-0 dark:border-slate-800 dark:bg-slate-950/60">
                          <span className="mb-1.5 block truncate text-xs text-slate-500 dark:text-slate-400" title={h}>{h || `Column ${c + 1}`}</span>
                          <select
                            aria-label={`What is ${h || `column ${c + 1}`}?`}
                            disabled={locked}
                            value={layout.mapping[c] ?? ''}
                            onChange={(e) => onChange({
                              layouts: job.layouts.map((l) => (l.id === layout.id ? ColumnMappingService.assign(l, c, (e.target.value || null) as ProductField | null) : l)),
                            })}
                            className={`min-h-[44px] w-full rounded-lg border bg-white px-2 text-sm font-medium dark:bg-slate-900 ${
                              check ? 'border-amber-400 dark:border-amber-600' : 'border-slate-300 dark:border-slate-700'
                            } ${layout.mapping[c] ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}
                          >
                            <option value="">Do not import</option>
                            {PRODUCT_FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
                          </select>
                          {check && <span className="mt-1 block text-[11px] font-medium text-amber-700 dark:text-amber-400">Check this</span>}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {layout.samples.slice(0, 5).map((row, r) => (
                    <tr key={r} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      {layout.headers.map((_, c) => (
                        <td key={c} className={`max-w-[240px] truncate border-r border-slate-100 px-3 py-2 last:border-r-0 dark:border-slate-800 ${layout.mapping[c] ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 dark:text-slate-600'}`}>
                          {row[c] || '\u00a0'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
