import { Download, History } from 'lucide-react';
import { ImportJob } from '../../types/import';
import { SalePilotImportService } from '../../services/salepilot/SalePilotImportService';
import { ImportReportService } from '../../services/import/ImportReportService';
import { ConfirmButton, Heading, card, muted, page, plural, primary, secondary } from './ui';

const STAGES = ['', 'Adding pages', 'Reading pages', 'Matching columns', 'Checking products', 'Comparing with the shop', 'Ready to import'];
const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function describe(job: ImportJob): string {
  const s = SalePilotImportService.summary(job.rows);
  if (!job.startedAt) return `${STAGES[job.stage]}${s.detected ? ` · ${plural(s.detected, 'product')} found` : ''}`;
  return [
    `${s.created} added`, `${s.updated} updated`, `${s.skipped} skipped`, `${s.failed} failed`, s.waiting ? `${s.waiting} still to send` : '',
  ].filter(Boolean).join(' · ');
}

export function JobList({ jobs, onOpen, onDelete, disabled }: {
  jobs: ImportJob[]; onOpen: (id: string) => void; onDelete: (id: string) => void; disabled: boolean;
}) {
  return (
    <ul className={`${card} divide-y divide-slate-200 dark:divide-slate-800`}>
      {jobs.map((job) => {
        const s = SalePilotImportService.summary(job.rows);
        const state = !job.startedAt ? 'Not started' : !job.finishedAt || s.waiting ? 'Unfinished' : s.failed ? 'Some failed' : 'Finished';
        return (
          <li key={job.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                {job.name}{job.storeName && <span className="font-normal text-slate-500 dark:text-slate-400"> · {job.storeName}</span>}
              </p>
              <p className={`mt-0.5 tabular-nums ${muted}`}>
                <span className={state === 'Finished' ? 'font-medium text-emerald-700 dark:text-emerald-400' : state === 'Not started' ? 'font-medium' : 'font-medium text-amber-700 dark:text-amber-400'}>{state}</span>
                {' · '}{describe(job)} · {when(job.finishedAt ?? job.startedAt ?? job.updatedAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {job.startedAt && <button type="button" onClick={() => ImportReportService.download(job)} className={secondary}><Download className="h-4 w-4" />Report</button>}
              <button type="button" disabled={disabled} onClick={() => onOpen(job.id)} className={secondary}>{state === 'Finished' ? 'Open' : 'Continue'}</button>
              <ConfirmButton disabled={disabled} label="Delete" confirm={job.startedAt ? 'Delete this record' : 'Delete this import'} onConfirm={() => onDelete(job.id)} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ImportHistoryView({ jobs, onOpen, onDelete, onNew, disabled }: {
  jobs: ImportJob[]; onOpen: (id: string) => void; onDelete: (id: string) => void; onNew: () => void; disabled: boolean;
}) {
  return (
    <div className={page}>
      <Heading title="Import history" text="Imports made on this device. Deleting one removes the record here; products already in your shop stay there." />
      {jobs.length === 0 ? (
        <div className={`${card} flex flex-col items-center px-6 py-12 text-center`}>
          <History className="h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">No imports yet</p>
          <button type="button" onClick={onNew} className={`${primary} mt-4`}>Import products to SalePilot</button>
        </div>
      ) : <JobList jobs={jobs} onOpen={onOpen} onDelete={onDelete} disabled={disabled} />}
    </div>
  );
}
