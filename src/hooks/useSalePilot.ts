import { useCallback, useEffect, useState } from 'react';
import { PosAccount, PosStore } from '../types/import';
import { ImportStorageService, SavedConnection } from '../services/import/ImportStorageService';
import { NotConnectedError, SalePilotAuthService } from '../services/salepilot/SalePilotAuthService';
import { salePilot } from '../services/salepilot/SalePilotConnector';

/**
 * none: never connected, or disconnected. ended: was connected, must connect
 * again. problem: still connected as far as we know, but there is no answer.
 */
export type ConnectionStatus = 'checking' | 'none' | 'connected' | 'ended' | 'problem';

export interface SalePilotConnection {
  status: ConnectionStatus;
  account: PosAccount | null;
  stores: PosStore[];
  storeId?: string;
  error: string | null;
  busy: boolean;
  connect: (returnTo: string) => Promise<void>;
  disconnect: () => Promise<void>;
  reload: () => Promise<void>;
  chooseStore: (id: string) => void;
  /** Something else found out that the connection is over. */
  markEnded: (message?: string) => void;
}

// Once per page load, however many times React mounts the app.
let returned: ReturnType<typeof SalePilotAuthService.finishConnect> | null = null;
export const connectReturn = () => (returned ??= SalePilotAuthService.finishConnect());

export function useSalePilot(): SalePilotConnection {
  const [status, setStatus] = useState<ConnectionStatus>('checking');
  const [account, setAccount] = useState<PosAccount | null>(null);
  const [stores, setStores] = useState<PosStore[]>([]);
  const [storeId, setStoreId] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [acc, list] = await Promise.all([salePilot.getAccount(), salePilot.listStores()]);
      const saved = await ImportStorageService.getConnection();
      const open = list.filter((s) => s.available);
      // The shop chosen before, unless access to it has gone.
      const preferred =
        open.find((s) => saved?.accountEmail === acc.email && s.id === saved.storeId) ?? (open.length === 1 ? open[0] : undefined);
      await ImportStorageService.saveConnection({
        accountName: acc.name, accountEmail: acc.email, storeId: preferred?.id, storeName: preferred?.name,
      });
      setAccount(acc);
      setStores(list);
      setStoreId(preferred?.id);
      setStatus('connected');
      setError(null);
    } catch (e) {
      setStatus(e instanceof NotConnectedError ? 'ended' : 'problem');
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const back = await connectReturn();
      const saved: SavedConnection | undefined = await ImportStorageService.getConnection().catch(() => undefined);
      if (!active) return;
      if (saved) setAccount({ name: saved.accountName, email: saved.accountEmail });
      if (back?.error) {
        setStatus(saved ? 'ended' : 'none');
        setError(back.error);
      } else if (back || saved) await load();
      else setStatus('none');
    })();
    return () => {
      active = false;
    };
  }, [load]);

  return {
    status, account, stores, storeId, error, busy,
    reload: load,
    connect: async (returnTo) => {
      setBusy(true);
      try {
        await SalePilotAuthService.connect(returnTo);
      } catch (e) {
        setBusy(false);
        setError((e as Error).message);
      }
    },
    disconnect: async () => {
      setBusy(true);
      try {
        await SalePilotAuthService.disconnect();
        await ImportStorageService.saveConnection(null);
        setAccount(null);
        setStores([]);
        setStoreId(undefined);
        setStatus('none');
        setError(null);
      } catch (e) {
        // Saying "disconnected" while SalePilot still allows it would be a lie.
        setError(`Not disconnected. ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    chooseStore: (id) => {
      const store = stores.find((s) => s.id === id && s.available);
      if (!store || !account) return;
      setStoreId(id);
      void ImportStorageService.saveConnection({ accountName: account.name, accountEmail: account.email, storeId: id, storeName: store.name });
    },
    markEnded: (message) => {
      setStatus('ended');
      setError(message ?? null);
    },
  };
}
