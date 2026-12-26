import { useCallback, useEffect, useRef, useState } from 'react';
import { ImportJob, ImportRow } from '../types/import';
import { ImportStorageService } from '../services/import/ImportStorageService';
import { RunOutcome, SalePilotImportService } from '../services/salepilot/SalePilotImportService';
import { salePilot } from '../services/salepilot/SalePilotConnector';

/** Saved in the shop, or possibly saved: no longer ours to edit. */
export const isLocked = (r: ImportRow) => r.status === 'created' || r.status === 'updated' || r.status === 'sending';

/** A row that failed or was skipped, and has been changed since, is to be sent. */
export const reopened = (r: ImportRow): ImportRow =>
  r.status === 'failed' || r.status === 'skipped' ? { ...r, status: 'pending', error: undefined, errorCode: undefined } : r;

export interface ImportJobs {
  jobs: ImportJob[];
  job: ImportJob | null;
  running: boolean;
  outcome: RunOutcome | null;
  /** Set when this device could not keep the latest changes. */
  saveError: string | null;
  create: (over: Pick<ImportJob, 'sessionId' | 'name'>) => ImportJob;
  open: (id: string) => Promise<ImportJob | undefined>;
  close: () => Promise<void>;
  update: (change: (job: ImportJob) => Partial<ImportJob>) => void;
  remove: (id: string) => Promise<void>;
  /** Write anything waiting to be saved. Call before leaving the page. */
  flush: () => Promise<void>;
  start: () => Promise<RunOutcome | null>;
}

export function useImportJob(): ImportJobs {
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [job, setJobState] = useState<ImportJob | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const current = useRef<ImportJob | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const runningRef = useRef(false);

  const setJob = (next: ImportJob | null) => {
    current.current = next;
    setJobState(next);
  };

  const refresh = useCallback(async () => setJobs(await ImportStorageService.listJobs()), []);
  useEffect(() => {
    refresh().catch(() => setSaveError('This browser is not letting the app keep imports. Private windows often do this.'));
  }, [refresh]);

  const persist = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current || !current.current) return;
    dirty.current = false;
    try {
      await ImportStorageService.saveJob(current.current);
      setSaveError(null);
      await refresh();
    } catch (e) {
      dirty.current = true;
      setSaveError('Your changes could not be saved on this device. It may be full.');
      throw e;
    }
  }, [refresh]);

  const update = useCallback<ImportJobs['update']>((change) => {
    if (!current.current) return;
    setJob({ ...current.current, ...change(current.current), updatedAt: Date.now() });
    dirty.current = true;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist().catch(() => {}), 300);
  }, [persist]);

  // Leaving mid-edit: do not wait for the timer.
  useEffect(() => {
    const save = () => void persist().catch(() => {});
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [persist]);

  const start = useCallback(async (): Promise<RunOutcome | null> => {
    // Two quick taps, or the same import open in two tabs, must not send twice.
    if (runningRef.current || !current.current?.storeId) return null;
    runningRef.current = true;
    setRunning(true);
    setOutcome(null);
    const run = async (): Promise<RunOutcome> => {
      update((j) => ({ startedAt: j.startedAt ?? Date.now(), finishedAt: undefined }));
      await persist();
      const out = await SalePilotImportService.run(current.current!, salePilot, async (rows) => {
        update(() => ({ rows }));
        await persist();
      });
      if (out.finished) {
        update(() => ({ finishedAt: Date.now() }));
        await persist();
      }
      return out;
    };
    let out: RunOutcome;
    try {
      out = navigator.locks
        ? await navigator.locks.request(`import-${current.current.id}`, { ifAvailable: true }, (lock) =>
            lock ? run() : { finished: false, error: 'This import is already running in another tab.' })
        : await run();
    } catch {
      out = { finished: false, error: 'This device could not save the progress, so the import stopped. Free some space, then carry on.' };
    }
    runningRef.current = false;
    setRunning(false);
    setOutcome(out);
    return out;
  }, [persist, update]);

  return {
    jobs, job, running, outcome, saveError, update, start,
    flush: persist,
    create: ({ sessionId, name }) => {
      const now = Date.now();
      const next: ImportJob = {
        id: crypto.randomUUID(), name, createdAt: now, updatedAt: now, stage: 1, sessionId,
        spreadsheets: [], layouts: [], tablesKey: '', rows: [],
      };
      setJob(next);
      setOutcome(null);
      return next;
    },
    open: async (id) => {
      await persist().catch(() => {});
      if (current.current?.id === id) return current.current;
      const found = await ImportStorageService.getJob(id);
      if (found) {
        setJob(found);
        setOutcome(null);
      }
      return found;
    },
    close: async () => {
      await persist().catch(() => {});
      setJob(null);
      setOutcome(null);
    },
    remove: async (id) => {
      if (current.current?.id === id) {
        dirty.current = false;
        setJob(null);
      }
      await ImportStorageService.deleteJob(id);
      await refresh();
    },
  };
}
