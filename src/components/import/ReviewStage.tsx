import { ChevronLeft, ChevronRight, Lock, Plus, Trash2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { FIELD_LABELS, ImportJob, ImportRow, PRODUCT_FIELDS, ProductField } from '../../types/import';
import { isLocked, reopened } from '../../hooks/useImportJob';
import { newRow, readField } from '../../services/import/ProductExtractionService';
import { RowCheck } from '../../services/salepilot/SalePilotValidationService';
import { Notice, card, field as fieldClass, link, muted, plural, secondary } from './ui';

export type ReviewFilter = 'all' | 'valid' | 'incomplete' | 'invalid' | 'unclear' | 'out' | 'failed';
const PAGE = 50;
const ALWAYS: ProductField[] = ['name', 'quantity', 'costPrice', 'price', 'category'];
const WIDTH: Record<ProductField, string> = {
  name: 'w-32 sm:w-56', quantity: 'w-24', costPrice: 'w-28', price: 'w-28', category: 'w-36', sku: 'w-32', barcode: 'w-40', unit: 'w-24', expiryDate: 'w-36', description: 'w-56',
};
const NUMERIC = new Set<ProductField>(['quantity', 'costPrice', 'price']);
const LEVEL = {
  valid: ['Ready', 'text-emerald-700 dark:text-emerald-400'],
  incomplete: ['Incomplete', 'text-amber-700 dark:text-amber-400'],
  invalid: ['Fix this', 'text-red-700 dark:text-red-400'],
} as const;

/** Keeps what is being typed to itself, and hands it over when the user moves on. */
function Cell({ row, name, tone, title, disabled, onCommit }: {
  row: ImportRow; name: ProductField; tone: '' | 'bad' | 'missing' | 'unclear'; title?: string; disabled: boolean;
  onCommit: (id: string, f: ProductField, v: string) => void;
}) {
  const saved = row.values[name];
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const ring = tone === 'bad' ? 'border-red-400 bg-red-50 dark:border-red-700 dark:bg-red-950/40'
    : tone === 'missing' ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'
    : tone === 'unclear' ? 'border-dashed border-amber-500 dark:border-amber-600'
    : 'border-transparent hover:border-slate-300 dark:hover:border-slate-700';
  return (
    <input
      type="text"
      inputMode={NUMERIC.has(name) ? 'decimal' : name === 'barcode' ? 'numeric' : 'text'}
      list={name === 'category' ? 'import-categories' : undefined}
      placeholder={name === 'expiryDate' ? 'YYYY-MM-DD' : undefined}
      aria-label={`${FIELD_LABELS[name]}, ${row.values.name || 'unnamed product'}`}
      aria-invalid={tone === 'bad'}
      title={title}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== saved && onCommit(row.id, name, text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(saved);
      }}
      className={`h-10 w-full rounded-md border bg-transparent px-2 text-sm text-slate-900 disabled:text-slate-500 dark:text-slate-100 dark:disabled:text-slate-400 ${NUMERIC.has(name) ? 'text-right tabular-nums' : ''} ${ring}`}
    />
  );
}

const Row = memo(function Row({ row, check, columns, onCommit, onSelect, onRemove, onShow, onPage }: {
  row: ImportRow; check?: RowCheck; columns: ProductField[];
  onCommit: (id: string, f: ProductField, v: string) => void;
  onSelect: (id: string, on: boolean) => void;
  onRemove: (id: string) => void;
  onShow: (id: string) => void;
  /** Open the photo a line came from. Absent when there is none. */
  onPage?: (source: string) => void;
}) {
  const locked = isLocked(row);
  const on = row.selected;
  const issues = on ? check?.issues ?? [] : [];
  const other = issues.find((i) => i.otherId)?.otherId;
  const [label, colour] = LEVEL[check?.level ?? 'valid'];
  const status = locked ? (row.status === 'sending' ? 'Not confirmed' : 'In the shop') : on ? label : 'Left out';
  const notes = [row.error && row.status === 'failed' ? row.error : null, ...issues.map((i) => i.message), !on || issues.length === 0 ? row.note : null].filter(Boolean);
  const surface = on ? 'bg-white dark:bg-slate-900' : 'bg-slate-50 dark:bg-slate-950';
  return (
    <>
      <tr id={`row-${row.id}`} className={`border-t border-slate-200 dark:border-slate-800 ${surface} ${on ? '' : 'opacity-60'}`}>
        <td className={`sticky left-0 z-10 w-11 min-w-11 px-2 text-center ${surface}`}>
          {locked
            ? <Lock className="mx-auto h-4 w-4 text-slate-400" aria-label="Already sent" />
            : <input type="checkbox" checked={on} onChange={(e) => onSelect(row.id, e.target.checked)} aria-label={`Import ${row.values.name || 'this product'}`} className="h-4.5 w-4.5 accent-blue-600" />}
        </td>
        {columns.map((f) => {
          const issue = issues.find((i) => i.field === f && i.level !== 'notice') ?? issues.find((i) => i.field === f);
          const tone = issue?.level === 'error' ? 'bad' : issue?.level === 'missing' ? 'missing' : issue || (on && row.unclear.includes(f)) ? 'unclear' : '';
          return (
            <td key={f} className={`p-1 ${f === 'name' ? `sticky left-11 z-10 ${surface}` : ''}`}>
              <Cell row={row} name={f} disabled={locked} onCommit={onCommit} tone={tone} title={issue?.message ?? (tone === 'unclear' ? 'Hard to read. Compare with the page.' : undefined)} />
            </td>
          );
        })}
        <td className={`whitespace-nowrap px-3 text-xs font-medium ${on && !locked ? colour : 'text-slate-500 dark:text-slate-400'}`}>{status}</td>
        <td className="pr-1 text-right">
          {!locked && (
            <button type="button" onClick={() => onRemove(row.id)} aria-label={`Remove ${row.values.name || 'this product'}`} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </td>
      </tr>
      {(notes.length > 0 || row.sources.length > 0) && (
        <tr className={surface}>
          <td className={`sticky left-0 z-10 ${surface}`} />
          <td colSpan={columns.length + 2} className={`px-3 pb-2 text-[11px] text-slate-500 dark:text-slate-400 ${on ? '' : 'opacity-60'}`}>
            <div className="sticky left-14 w-max max-w-[min(70vw,40rem)]">
            {row.sources.map((s) => (onPage && /^Page \d+$/.test(s)
              ? <button key={s} type="button" onClick={() => onPage(s)} className="mr-2 font-medium text-blue-600 hover:underline dark:text-blue-400">{s}</button>
              : <span key={s} className="mr-2">{s}</span>))}
            {notes.join(' · ')}
            {other && <button type="button" onClick={() => onShow(other)} className="ml-2 font-medium text-blue-600 hover:underline dark:text-blue-400">Show the other line</button>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

export function ReviewStage({ job, checks, categories, filter, onFilter, onUpdate, onPage }: {
  job: ImportJob;
  checks: Map<string, RowCheck>;
  categories: string[];
  filter: ReviewFilter;
  onFilter: (f: ReviewFilter) => void;
  onUpdate: (change: (job: ImportJob) => Partial<ImportJob>) => void;
  onPage?: (source: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [pageNo, setPageNo] = useState(0);
  const [allColumns, setAllColumns] = useState(false);
  const [category, setCategory] = useState('');
  const [removed, setRemoved] = useState<{ row: ImportRow; at: number } | null>(null);
  const { rows } = job;

  const level = (r: ImportRow) => checks.get(r.id)?.level ?? 'valid';
  const matches: Record<ReviewFilter, (r: ImportRow) => boolean> = {
    all: () => true,
    valid: (r) => r.selected && !isLocked(r) && level(r) === 'valid',
    incomplete: (r) => r.selected && !isLocked(r) && level(r) === 'incomplete',
    invalid: (r) => r.selected && !isLocked(r) && level(r) === 'invalid',
    unclear: (r) => r.selected && !isLocked(r) && r.unclear.length > 0,
    out: (r) => !r.selected,
    failed: (r) => r.selected && r.status === 'failed',
  };
  const count = (f: ReviewFilter) => rows.filter(matches[f]).length;

  // Rows stay listed while they are being put right; the list is made again
  // only when the filter, the search or the number of rows changes.
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => matches[filter](r) && (!q || [r.values.name, r.values.sku, r.values.barcode].some((v) => v.toLowerCase().includes(q)))).map((r) => r.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, query, rows.length, job.id]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const visible = listed.map((id) => byId.get(id)).filter((r): r is ImportRow => Boolean(r));

  const pages = Math.max(1, Math.ceil(visible.length / PAGE));
  const at = Math.min(pageNo, pages - 1);
  useEffect(() => setPageNo(0), [filter, query]);
  const columns = PRODUCT_FIELDS.filter((f) => allColumns || ALWAYS.includes(f) || rows.some((r) => r.values[f]));

  const patch = useCallback((change: (r: ImportRow) => ImportRow) => onUpdate((j) => ({ rows: j.rows.map(change), edited: true })), [onUpdate]);
  const commit = useCallback((id: string, f: ProductField, text: string) => patch((r) => {
    if (r.id !== id || isLocked(r)) return r;
    const read = readField(f, text);
    return {
      ...reopened(r),
      values: { ...r.values, [f]: read.value },
      unclear: [...r.unclear.filter((x) => x !== f), ...(read.unclear ? [f] : [])],
      // What it matched in the shop may no longer be true.
      decision: f === 'name' || f === 'sku' || f === 'barcode' || r.decision?.kind === 'update' ? undefined : r.decision,
    };
  }), [patch]);
  const select = useCallback((id: string, on: boolean) => patch((r) => (r.id === id ? { ...r, selected: on } : r)), [patch]);
  const remove = useCallback((id: string) => onUpdate((j) => {
    const index = j.rows.findIndex((r) => r.id === id);
    setRemoved({ row: j.rows[index], at: index });
    return { rows: j.rows.filter((r) => r.id !== id), edited: true };
  }), [onUpdate]);

  const [target, setTarget] = useState<string | null>(null);
  const show = useCallback((id: string) => {
    onFilter('all');
    setQuery('');
    setTarget(id);
  }, [onFilter]);
  useEffect(() => {
    if (!target) return;
    const index = listed.indexOf(target);
    if (index < 0) return;
    setPageNo(Math.floor(index / PAGE));
    const t = window.setTimeout(() => {
      const el = document.getElementById(`row-${target}`);
      el?.scrollIntoView({ block: 'center' });
      el?.querySelector<HTMLInputElement>('input[type=text]')?.focus();
      setTarget(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [target, listed]);

  const free = visible.filter((r) => !isLocked(r));
  const allOn = free.length > 0 && free.every((r) => r.selected);
  const picked = free.filter((r) => r.selected);
  const filters: [ReviewFilter, string][] = [
    ['all', 'All'], ['valid', 'Ready'], ['incomplete', 'Incomplete'], ['invalid', 'Fix these'], ['unclear', 'Hard to read'], ['failed', 'Failed'], ['out', 'Left out'],
  ];

  return (
    <div className="space-y-4">
      {Boolean(job.merged) && <Notice>{plural(job.merged!, 'line')} appeared on two pages and {job.merged === 1 ? 'was' : 'were'} kept once.</Notice>}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        {filters.map(([id, label]) => {
          const n = count(id);
          if (n === 0 && id !== 'all' && id !== filter) return null;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => onFilter(id)}
              className={`min-h-[40px] rounded-lg border px-3 text-xs font-medium ${
                filter === id
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {label} <span className="tabular-nums opacity-70">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find by name, SKU or barcode" aria-label="Find a product" className={`${fieldClass} min-w-0 flex-1 sm:max-w-xs`} />
        <form
          className="flex min-w-0 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const ids = new Set(picked.map((r) => r.id));
            patch((r) => (ids.has(r.id) ? { ...r, values: { ...r.values, category: category.trim() }, unclear: r.unclear.filter((f) => f !== 'category'), decision: r.decision?.kind === 'update' ? undefined : r.decision } : r));
            setCategory('');
          }}
        >
          <input type="text" list="import-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" aria-label="Category for the ticked products" className={`${fieldClass} w-36 min-w-0 flex-1`} />
          <button type="submit" disabled={!category.trim() || picked.length === 0} className={`${secondary} whitespace-nowrap`}>Set for {picked.length} shown</button>
        </form>
        <div className="flex gap-2 sm:ml-auto">
          <button type="button" onClick={() => setAllColumns((v) => !v)} className={secondary}>{allColumns ? 'Fewer columns' : 'All columns'}</button>
          <button
            type="button"
            onClick={() => {
              const row = newRow({ note: 'Added by hand.' });
              onUpdate((j) => ({ rows: [...j.rows, row], edited: true }));
              show(row.id);
            }}
            className={secondary}
          >
            <Plus className="h-4 w-4" />Add product
          </button>
        </div>
      </div>
      <datalist id="import-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>

      {removed && (
        <Notice action={
          <button type="button" className={link} onClick={() => {
            onUpdate((j) => ({ rows: [...j.rows.slice(0, removed.at), removed.row, ...j.rows.slice(removed.at)] }));
            setRemoved(null);
          }}>Undo</button>
        }>
          Removed {removed.row.values.name || 'a line'}.
        </Notice>
      )}

      {visible.length === 0 ? (
        <div className={`${card} px-6 py-10 text-center`}><p className={muted}>{query ? 'Nothing matches that search.' : 'Nothing here.'}</p></div>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-left">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 w-11 min-w-11 bg-slate-50 px-2 text-center dark:bg-slate-950">
                  <input
                    type="checkbox"
                    aria-label="Tick every product in this list"
                    checked={allOn}
                    disabled={free.length === 0}
                    onChange={(e) => {
                      const ids = new Set(free.map((r) => r.id));
                      const on = e.target.checked;
                      patch((r) => (ids.has(r.id) ? { ...r, selected: on } : r));
                    }}
                    className="h-4.5 w-4.5 accent-blue-600"
                  />
                </th>
                {columns.map((f) => (
                  <th key={f} className={`px-3 py-3 font-medium ${NUMERIC.has(f) ? 'text-right' : ''} ${f === 'name' ? 'sticky left-11 z-10 bg-slate-50 dark:bg-slate-950' : ''}`}><div className={`${WIDTH[f]} max-w-full`}>{FIELD_LABELS[f]}</div></th>
                ))}
                <th className="px-3 font-medium">Status</th>
                <th className="w-12" aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {visible.slice(at * PAGE, (at + 1) * PAGE).map((row) => (
                <Row key={row.id} row={row} check={checks.get(row.id)} columns={columns} onCommit={commit} onSelect={select} onRemove={remove} onShow={show} onPage={onPage} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <p className={`tabular-nums ${muted}`}>{at * PAGE + 1}–{Math.min((at + 1) * PAGE, visible.length)} of {visible.length.toLocaleString()}</p>
          <div className="flex gap-2">
            <button type="button" disabled={at === 0} onClick={() => setPageNo(at - 1)} aria-label="Previous products" className={secondary}><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" disabled={at >= pages - 1} onClick={() => setPageNo(at + 1)} aria-label="More products" className={secondary}><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
