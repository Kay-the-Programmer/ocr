import { IDBPDatabase, openDB } from 'idb';
import { ImportJob } from '../../types/import';

/**
 * Imports in progress and finished, on this device. A database of its own: a
 * new version of the OCR one could not open while an older tab still had it.
 * No keys or tokens are ever written here.
 */
export interface SavedConnection {
  accountName: string;
  accountEmail: string;
  storeId?: string;
  storeName?: string;
}

let db: Promise<IDBPDatabase> | null = null;
const open = () =>
  (db ??= openDB('optitable-imports-db', 1, {
    upgrade(d) {
      d.createObjectStore('jobs', { keyPath: 'id' });
      d.createObjectStore('connection');
    },
  }));

export class ImportStorageService {
  static async saveJob(job: ImportJob): Promise<void> {
    await (await open()).put('jobs', job);
  }
  static async getJob(id: string): Promise<ImportJob | undefined> {
    return (await open()).get('jobs', id);
  }
  static async deleteJob(id: string): Promise<void> {
    await (await open()).delete('jobs', id);
  }
  static async listJobs(): Promise<ImportJob[]> {
    const all = (await (await open()).getAll('jobs')) as ImportJob[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  static async getConnection(): Promise<SavedConnection | undefined> {
    return (await open()).get('connection', 'salepilot');
  }
  static async saveConnection(c: SavedConnection | null): Promise<void> {
    const d = await open();
    if (c) await d.put('connection', c, 'salepilot');
    else await d.delete('connection', 'salepilot');
  }
}
