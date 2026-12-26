import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { FIELD_LABELS, ImportJob, ImportRow, PosProduct, ProductField, RowDecision } from '../../types/import';
import { SalePilotConnection } from '../../hooks/useSalePilot';
import { isLocked, reopened } from '../../hooks/useImportJob';
import { ProductMatch, SalePilotDuplicateDetectionService as Duplicates, currentValue } from '../../services/salepilot/SalePilotDuplicateDetectionService';
import { salePilotUnit } from '../../services/salepilot/SalePilotConnector';
import { ConnectPanel, StorePicker } from './SalePilotIntegrationView';
import { Notice, card, link, muted, plural, secondary } from './ui';

const PAGE = 40;
/** A new name is offered but not ticked: "Coke" should not quietly rename "Coca-Cola 500ml". */
const ticked = (fields: ProductField[]) => (fields.length > 1 ? fields.filter((f) => f !== 'name') : fields);

function MatchCard({ row, matches, twice, onDecide }: {
  row: ImportRow; matches: ProductMatch[]; twice: boolean; onDecide: (d: RowDecision) => void;
}) {
  const d = row.decision;
  const [viewing, setViewing] = useState(d?.productId ?? matches[0].product.id);
  const match = matches.find((m) => m.product.id === (d?.kind === 'update' ? d.productId : viewing)) ?? matches[0];
  const differs = Duplicates.differences(row, match.product);
  const canBeNew = Duplicates.canBeNew(matches);
  const choose = (product: PosProduct) => {
    setViewing(product.id);
    if (d?.kind === 'update') {
      const fields = ticked(Duplicates.differences(row, product));
      onDecide(fields.length ? { kind: 'update', productId: product.id, fields } : { kind: 'skip' });
    }
  };
  const options: [RowDecision['kind'], string, boolean, () => void][] = [
    ['skip', 'Skip', true, () => onDecide({ kind: 'skip' })],
    ['update', 'Update', differs.length > 0, () => onDecide({ kind: 'update', productId: match.product.id, fields: ticked(differs) })],
    ['create', 'Add as new', canBeNew, () => onDecide({ kind: 'create', sameName: true })],
  ];
  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-slate-900 dark:text-slate-100">{row.values.name}</p>
          {matches.length === 1 ? (
            <p className={`mt-0.5 ${muted}`}>
              {match.by === 'similar name' ? 'Could be' : 'Matches'} <span className="font-medium text-slate-700 dark:text-slate-200">{match.product.name}</span>
              {match.by === 'similar name' ? '' : ` by ${match.by}`}{match.product.archived ? ' (archived)' : ''}
            </p>
          ) : (
            <label className={`mt-1 flex flex-wrap items-center gap-2 ${muted}`}>
              Compare with
              <select value={match.product.id} onChange={(e) => choose(matches.find((m) => m.product.id === e.target.value)!.product)} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900">
                {matches.map((m) => <option key={m.product.id} value={m.product.id}>{m.product.name} ({m.by}){m.product.archived ? ', archived' : ''}</option>)}
              </select>
            </label>
          )}
        </div>
        <div role="group" aria-label={`What to do with ${row.values.name}`} className="flex shrink-0 overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700">
          {options.map(([kind, label, can, act]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={d?.kind === kind}
              disabled={!can}
              onClick={act}
              className={`min-h-[44px] flex-1 border-r border-slate-300 px-3.5 text-xs font-medium whitespace-nowrap last:border-r-0 disabled:opacity-40 dark:border-slate-700 ${
                d?.kind === kind ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {d?.kind === 'update' && (
        <div className="grid gap-x-6 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 sm:grid-cols-2 dark:bg-slate-950/60">
          {differs.map((f) => {
            const on = d.fields?.includes(f) ?? false;
            const next = f === 'unit' ? salePilotUnit(row.values.unit) : row.values[f];
            return (
              <label key={f} className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    const fields = on ? d.fields!.filter((x) => x !== f) : [...(d.fields ?? []), f];
                    onDecide(fields.length ? { ...d, fields } : { kind: 'skip' });
                  }}
                  className="h-4 w-4 shrink-0 accent-blue-600"
                />
                <span className="min-w-0">
                  {FIELD_LABELS[f]}: <span className="text-slate-500 line-through dark:text-slate-400">{currentValue(match.product, f) || 'empty'}</span>{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{next}</span>
                </span>
              </label>
            );
          })}
        </div>
      )}
      {differs.length === 0 && <p className={muted}>The shop already has the same details, so there is nothing to update.</p>}
      {!canBeNew && <p className={muted}>To add it as a new product, give it a different SKU or barcode in “Check products”.</p>}
      {twice && <p className="text-xs font-medium text-red-700 dark:text-red-400">Another line updates this same product. Skip one of them.</p>}
    </li>
  );
}

function Group({ title, text, rows, action, children }: {
  title: string; text: string; rows: ImportRow[]; action?: React.ReactNode; children: (r: ImportRow) => React.ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  if (rows.length === 0) return null;
  return (
    <section className={card}>
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title} <span className="font-normal tabular-nums text-slate-500 dark:text-slate-400">{rows.length}</span></h2>
          <p className={`mt-0.5 ${muted}`}>{text}</p>
        </div>
        {action}
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">{rows.slice(0, shown).map(children)}</ul>
      {rows.length > shown && <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800"><button type="button" onClick={() => setShown((n) => n + PAGE)} className={link}>Show {Math.min(PAGE, rows.length - shown)} more</button></div>}
    </section>
  );
}

export function CompareStage({ job, connection, matches, loading, loadError, onReload, onConnect, onStore, onRows }: {
  job: ImportJob;
  connection: SalePilotConnection;
  /** null until the shop's products have been read. */
  matches: Map<string, ProductMatch[]> | null;
  loading: boolean;
  loadError: string | null;
  onReload: () => void;
  onConnect: () => void;
  onStore: (id: string) => void;
  onRows: (change: (r: ImportRow) => ImportRow) => void;
}) {
  if (connection.status !== 'connected') return <ConnectPanel connection={connection} onConnect={onConnect} />;

  const started = job.rows.some(isLocked);
  const active = job.rows.filter((r) => r.selected && !isLocked(r));
  const twice = Duplicates.updatedTwice(job.rows);
  // Grouped by what was found, not by what was chosen, so nothing jumps about.
  const likely = active.filter((r) => matches?.get(r.id)?.every((m) => m.by === 'similar name'));
  const exact = active.filter((r) => matches?.get(r.id)?.some((m) => m.by !== 'similar name'));
  const fresh = active.filter((r) => matches && !matches.has(r.id));
  const undecided = likely.filter((r) => !r.decision).length;

  const decide = (id: string, decision: RowDecision) => onRows((r) => (r.id === id ? { ...reopened(r), decision } : r));
  const updateAll = (fields?: ProductField[]) => {
    const ids = new Set(exact.map((r) => r.id));
    const taken = new Set<string>();
    onRows((r) => {
      const product = ids.has(r.id) ? matches!.get(r.id)!.find((m) => m.by !== 'similar name')!.product : undefined;
      if (!product) return r;
      const differs = Duplicates.differences(r, product);
      const change = fields ? differs.filter((f) => fields.includes(f)) : ticked(differs);
      if (change.length === 0 || taken.has(product.id)) return { ...reopened(r), decision: { kind: 'skip' } };
      taken.add(product.id);
      return { ...reopened(r), decision: { kind: 'update', productId: product.id, fields: change } };
    });
  };
  const list = (r: ImportRow) => <MatchCard key={r.id} row={r} matches={matches!.get(r.id)!} twice={twice.has(r.id)} onDecide={(d) => decide(r.id, d)} />;

  return (
    <div className="space-y-5">
      <section className={`${card} p-4`}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Import into</h2>
            <p className={`mt-0.5 ${muted}`}>Signed in as {connection.account?.email}</p>
          </div>
          {job.storeId && <button type="button" onClick={onReload} disabled={loading} className={secondary}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Check again</button>}
        </div>
        <StorePicker connection={connection} value={job.storeId} onChange={onStore} disabled={started || loading} />
        {started && <p className={`mt-3 ${muted}`}>Part of this import is already in {job.storeName}, so the rest goes there too.</p>}
      </section>

      {!job.storeId && <Notice>Choose the shop these products belong to.</Notice>}
      {loading && <p role="status" className={muted}>Reading what {job.storeName} already sells…</p>}
      {loadError && <Notice tone="bad" action={<button type="button" onClick={onReload} className={secondary}>Try again</button>}>{loadError}</Notice>}

      {matches && !loading && (
        <>
          {undecided > 0 && <Notice tone="warn">{plural(undecided, 'product')} might already be in the shop. Choose what to do with {undecided === 1 ? 'it' : 'each'}.</Notice>}
          <Group title="Might already be in the shop" text="The names are close but not the same." rows={likely} action={
            <button type="button" className={secondary} onClick={() => {
              const ids = new Set(likely.map((r) => r.id));
              onRows((r) => (ids.has(r.id) ? { ...reopened(r), decision: { kind: 'create', sameName: true } } : r));
            }}>Add all as new</button>
          }>{list}</Group>
          <Group title="Already in the shop" text="Skipped unless you choose to update them. Quantities replace what is there; they are not added." rows={exact} action={
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary} onClick={() => { const ids = new Set(exact.map((r) => r.id)); onRows((r) => (ids.has(r.id) ? { ...reopened(r), decision: { kind: 'skip' } } : r)); }}>Skip all</button>
              <button type="button" className={secondary} onClick={() => updateAll(['price', 'costPrice'])}>Update prices</button>
              <button type="button" className={secondary} onClick={() => updateAll(['quantity'])}>Update quantities</button>
              <button type="button" className={secondary} onClick={() => updateAll()}>Update all details</button>
            </div>
          }>{list}</Group>
          <Group title="New products" text={`Not found in ${job.storeName}. They will be added.`} rows={fresh}>
            {(r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate text-slate-900 dark:text-slate-100">{r.values.name}</span>
                <span className={`shrink-0 tabular-nums ${muted}`}>{[r.values.quantity && `${r.values.quantity} in stock`, r.values.price && `sells at ${r.values.price}`].filter(Boolean).join(' · ')}</span>
              </li>
            )}
          </Group>
        </>
      )}
    </div>
  );
}
