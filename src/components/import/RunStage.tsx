import { Download } from 'lucide-react';
import { ImportJob, ImportRow } from '../../types/import';
import { RunOutcome, SalePilotImportService, toSend } from '../../services/salepilot/SalePilotImportService';
import { ImportReportService } from '../../services/import/ImportReportService';
import { Notice, card, muted, plural, primary, secondary } from './ui';

export function Counts({ rows }: { rows: ImportRow[] }) {
  const s = SalePilotImportService.summary(rows);
  const items: [string, number, string?][] = [
    ['Found', s.detected], ['Approved', s.approved], ['Added', s.created, 'text-emerald-700 dark:text-emerald-400'], ['Updated', s.updated, 'text-emerald-700 dark:text-emerald-400'],
    ['Skipped', s.skipped], ['Failed', s.failed, s.failed ? 'text-red-700 dark:text-red-400' : undefined],
  ];
  return (
    <dl className="grid grid-cols-3 gap-4 sm:grid-cols-6">
      {items.map(([label, n, colour]) => (
        <div key={label}>
          <dt className={muted}>{label}</dt>
          <dd className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${colour ?? 'text-slate-900 dark:text-slate-100'}`}>{n.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}

export function RunStage({ job, running, outcome, onStart, onConnect, onCorrect, onCompare, onNew }: {
  job: ImportJob; running: boolean; outcome: RunOutcome | null;
  onStart: () => void; onConnect: () => void; onCorrect: () => void; onCompare: () => void; onNew: () => void;
}) {
  const s = SalePilotImportService.summary(job.rows);
  const queue = toSend(job.rows);
  const active = job.rows.filter((r) => r.selected);
  const adding = queue.filter((r) => r.decision?.kind === 'create').length;
  const updating = queue.length - adding;
  const skipping = active.filter((r) => r.decision?.kind === 'skip').length;
  const failed = active.filter((r) => r.status === 'failed');
  // A clash is settled by choosing what to do; anything else by correcting it.
  const clash = (r: ImportRow) => Boolean(r.errorCode?.startsWith('DUPLICATE'));
  const clashes = failed.some(clash);
  const onlyClashes = clashes && failed.every(clash);
  const done = active.length - s.waiting;
  const unsure = active.some((r) => r.status === 'sending');

  if (running) {
    const share = active.length ? Math.round((done / active.length) * 100) : 0;
    return (
      <section className={`${card} space-y-5 p-5`}>
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Importing into {job.storeName}…</h2>
            <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">{done.toLocaleString()} of {active.length.toLocaleString()}</span>
          </div>
          <div role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Import progress" className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="h-full rounded-full bg-blue-600 transition-[width]" style={{ width: `${share}%` }} />
          </div>
          <p className={`mt-2 ${muted}`}>Keep this page open. If the connection drops, you can carry on later and nothing is added twice.</p>
        </div>
        <Counts rows={job.rows} />
      </section>
    );
  }

  const begun = Boolean(job.startedAt);
  const finished = Boolean(job.finishedAt) && s.waiting === 0 && queue.every((r) => r.status === 'failed');
  const onlyFailed = queue.length > 0 && queue.every((r) => r.status === 'failed');
  const startLabel = queue.length === 0 ? 'Finish without adding anything'
    : onlyFailed ? `Try the failed ${failed.length === 1 ? 'one' : failed.length} again`
    : begun ? `Carry on with ${plural(queue.length, 'product')}`
    : `Import ${plural(queue.length, 'product')}`;

  return (
    <div className="space-y-5">
      {outcome && !outcome.finished && (
        <Notice tone="bad" action={outcome.reconnect ? <button type="button" onClick={onConnect} className={secondary}>Connect again</button> : undefined}>
          The import stopped. {outcome.error} {done > 0 && `${plural(done, 'product')} already done ${done === 1 ? 'is' : 'are'} safe.`}
        </Notice>
      )}
      {!outcome && unsure && <Notice tone="warn">This import stopped part-way. Carry on and SalePilot will say which products it already has, so none is added twice.</Notice>}
      {finished && failed.length === 0 && <Notice tone="good">Done. {s.created + s.updated > 0 ? `${plural(s.created + s.updated, 'product')} saved in ${job.storeName}.` : 'Nothing needed changing.'}</Notice>}
      {finished && failed.length > 0 && <Notice tone="warn">{plural(failed.length, 'product')} could not be saved. The rest are done.</Notice>}

      <section className={`${card} space-y-5 p-5`}>
        {begun ? <Counts rows={job.rows} /> : (
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Ready to import into {job.storeName}</h2>
            <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-300">
              <li>{plural(adding, 'new product')} will be added</li>
              {updating > 0 && <li>{plural(updating, 'product')} in the shop will be updated, only in the details you ticked</li>}
              {skipping > 0 && <li>{plural(skipping, 'product')} will be skipped</li>}
              {s.detected > s.approved && <li>{plural(s.detected - s.approved, 'line')} left out</li>}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2.5">
          {!finished && <button type="button" onClick={onStart} className={primary}>{startLabel}</button>}
          {finished && failed.length > 0 && (
            <>
              {onlyClashes && <button type="button" onClick={onCompare} className={primary}>Compare with the shop again</button>}
              <button type="button" onClick={onCorrect} className={onlyClashes ? secondary : primary}>Correct the failed {failed.length === 1 ? 'one' : failed.length}</button>
              {clashes && !onlyClashes && <button type="button" onClick={onCompare} className={secondary}>Compare with the shop again</button>}
              <button type="button" onClick={onStart} className={secondary}>Try again as they are</button>
            </>
          )}
          {begun && <button type="button" onClick={() => ImportReportService.download(job)} className={secondary}><Download className="h-4 w-4" />Download report</button>}
          {finished && <button type="button" onClick={onNew} className={secondary}>Start another import</button>}
        </div>
      </section>

      {failed.length > 0 && (
        <section className={card}>
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">Not saved</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {failed.slice(0, 100).map((r) => (
              <li key={r.id} className="px-4 py-2.5 text-sm">
                <p className="font-medium text-slate-900 dark:text-slate-100">{r.values.name || 'Unnamed product'}</p>
                <p className="mt-0.5 text-xs text-red-700 dark:text-red-400">{r.error}</p>
              </li>
            ))}
          </ul>
          {failed.length > 100 && <p className={`px-4 py-3 ${muted}`}>The report lists all {failed.length}.</p>}
        </section>
      )}
    </div>
  );
}
