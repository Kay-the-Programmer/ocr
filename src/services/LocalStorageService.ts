import { openDB, IDBPDatabase } from 'idb';
import {
  AppPreferences,
  DEFAULT_OCR_CONFIG,
  ProcessingSession,
  SessionSummary,
} from '../types/ocr';

const DB_NAME = 'optitable-ocr-db';
const DB_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const PREFS_STORE = 'preferences';
const PREFS_KEY = 'app-prefs';

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'light',
  sidebarCollapsed: false,
  defaultConfig: DEFAULT_OCR_CONFIG,
};

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
          const store = db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains(PREFS_STORE)) {
          db.createObjectStore(PREFS_STORE);
        }
      },
    });
  }
  return dbPromise;
}

export class LocalStorageService {
  static async saveSession(session: ProcessingSession): Promise<void> {
    const db = await getDB();
    await db.put(SESSIONS_STORE, {
      ...session,
      updatedAt: Date.now(),
    });
  }

  static async getSession(id: string): Promise<ProcessingSession | undefined> {
    const db = await getDB();
    return (await db.get(SESSIONS_STORE, id)) as ProcessingSession | undefined;
  }

  static async deleteSession(id: string): Promise<void> {
    const db = await getDB();
    await db.delete(SESSIONS_STORE, id);
  }

  static async listSessionSummaries(): Promise<SessionSummary[]> {
    const db = await getDB();
    const all = (await db.getAll(SESSIONS_STORE)) as ProcessingSession[];
    return all
      .map((s) => {
        const completed = s.documents.filter((d) => d.status === 'completed' && d.result);
        const tableCount = completed.reduce(
          (sum, d) => sum + (d.result?.tables.length ?? 0),
          0
        );
        const wordCount = completed.reduce(
          (sum, d) => sum + (d.result?.words.length ?? 0),
          0
        );
        const avgConfidence =
          completed.length > 0
            ? Math.round(
                completed.reduce((sum, d) => sum + (d.result?.confidence ?? 0), 0) /
                  completed.length
              )
            : 0;
        return {
          id: s.id,
          name: s.name,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          documentCount: s.documents.length,
          completedCount: completed.length,
          tableCount,
          wordCount,
          avgConfidence,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  static async loadPreferences(): Promise<AppPreferences> {
    try {
      const db = await getDB();
      const stored = (await db.get(PREFS_STORE, PREFS_KEY)) as Partial<AppPreferences> | undefined;
      if (!stored) return DEFAULT_PREFERENCES;
      return {
        theme: stored.theme === 'dark' ? 'dark' : 'light',
        sidebarCollapsed: Boolean(stored.sidebarCollapsed),
        defaultConfig: { ...DEFAULT_OCR_CONFIG, ...(stored.defaultConfig ?? {}) },
      };
    } catch {
      return DEFAULT_PREFERENCES;
    }
  }

  static async savePreferences(prefs: AppPreferences): Promise<void> {
    const db = await getDB();
    await db.put(PREFS_STORE, prefs, PREFS_KEY);
  }

  static async clearAllData(): Promise<void> {
    const db = await getDB();
    await db.clear(SESSIONS_STORE);
  }
}
