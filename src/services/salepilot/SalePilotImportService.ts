import { ImportJob, ImportRow, PosConnector, PosRowResult } from '../../types/import';
import { NotConnectedError, SalePilotError, UnreachableError } from './SalePilotAuthService';

const BATCH = 50;
const isSaved = (r: ImportRow) => r.status === 'created' || r.status === 'updated';

export interface RunOutcome {
  finished: boolean;
  /** Why it stopped early. */
  error?: string;
  reconnect?: boolean;
}

/** Rows that still have to be sent. */
export const toSend = (rows: ImportRow[]) =>
  rows.filter((r) => r.selected && !isSaved(r) && (r.decision?.kind === 'create' || r.decision?.kind === 'update'));

export class SalePilotImportService {
  /**
   * Send the approved rows, a batch at a time.
   *
   * Safe to stop and start at any point. Each row's id goes with it and the
   * server saves a given id once, so a batch whose reply was lost is simply
   * sent again. `save` is awaited before and after every batch: if the phone
   * dies in between, the next run starts by asking what was saved.
   */
  static async run(
    job: ImportJob,
    connector: PosConnector,
    save: (rows: ImportRow[]) => Promise<void>,
    wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
  ): Promise<RunOutcome> {
    const storeId = job.storeId!;
    let rows = job.rows;
    const patch = async (change: (r: ImportRow) => Partial<ImportRow> | null) => {
      rows = rows.map((r) => {
        const c = change(r);
        return c ? { ...r, ...c } : r;
      });
      await save(rows);
    };
    const apply = (results: PosRowResult[]) => {
      const by = new Map(results.map((r) => [r.rowId, r]));
      return patch((r) => {
        const res = by.get(r.id);
        return res ? { status: res.status, productId: res.productId ?? r.productId, error: res.message, errorCode: res.code } : null;
      });
    };

    /** Lost connections and "slow down" are waited out; anything else is an answer. */
    const patiently = async <T>(call: () => Promise<T>): Promise<T> => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await call();
        } catch (e) {
          const busy = e instanceof SalePilotError && (e.status === 429 || e.status === 502 || e.status === 503 || e.status === 504);
          if (attempt >= 3 || !(busy || e instanceof UnreachableError)) throw e;
          await wait(busy && (e as SalePilotError).retryAfter ? Math.min((e as SalePilotError).retryAfter!, 60) * 1000 : 1000 * 2 ** attempt);
        }
      }
    };

    try {
      await patch((r) => (r.selected && r.decision?.kind === 'skip' && !isSaved(r) ? { status: 'skipped', error: undefined, errorCode: undefined } : null));
      await apply(await patiently(() => connector.importedRows(storeId, job.id)));

      const queue = toSend(rows).map((r) => r.id);
      for (let i = 0; i < queue.length; i += BATCH) {
        const ids = new Set(queue.slice(i, i + BATCH));
        await patch((r) => (ids.has(r.id) ? { status: 'sending', error: undefined, errorCode: undefined } : null));
        const batch = rows.filter((r) => ids.has(r.id));
        try {
          await apply(await patiently(() => connector.importRows(storeId, job.id, batch)));
        } catch (e) {
          // Refused as a whole, and nothing in it was saved: carry on with the rest.
          if (!(e instanceof SalePilotError && e.code === 'BATCH_FAILED')) throw e;
          await patch((r) => (ids.has(r.id) ? { status: 'failed', error: e.message, errorCode: e.code } : null));
        }
      }
      return { finished: true };
    } catch (e) {
      // Rows left as "sending" may or may not be saved. The next run asks.
      if (!(e instanceof UnreachableError)) await patch((r) => (r.status === 'sending' ? { status: 'pending' } : null));
      if (e instanceof NotConnectedError) return { finished: false, error: e.message, reconnect: true };
      if (e instanceof UnreachableError || e instanceof SalePilotError) return { finished: false, error: e.message };
      throw e;
    }
  }

  static summary(rows: ImportRow[]) {
    const count = (s: ImportRow['status']) => rows.filter((r) => r.selected && r.status === s).length;
    return {
      detected: rows.length,
      approved: rows.filter((r) => r.selected).length,
      created: count('created'),
      updated: count('updated'),
      skipped: count('skipped'),
      failed: count('failed'),
      waiting: rows.filter((r) => r.selected && (r.status === 'pending' || r.status === 'sending')).length,
    };
  }
}
