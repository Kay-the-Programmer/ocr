import { ExternalLink, Link2, RefreshCw, Store } from 'lucide-react';
import { SalePilotConnection } from '../../hooks/useSalePilot';
import { ConfirmButton, Heading, Notice, card, muted, page, primary, secondary } from './ui';

/** Choosing a shop: the same list in settings and in the middle of an import. */
export function StorePicker({ connection, value, onChange, disabled }: {
  connection: SalePilotConnection; value?: string; onChange: (id: string) => void; disabled?: boolean;
}) {
  if (connection.stores.length === 0) {
    return <p className={muted}>This account has no shops yet. Create one in SalePilot, then refresh.</p>;
  }
  return (
    <div role="radiogroup" aria-label="Shop" className="grid gap-2 sm:grid-cols-2">
      {connection.stores.map((s) => (
        <label
          key={s.id}
          className={`flex min-h-[52px] items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm ${
            value === s.id
              ? 'border-blue-600 bg-blue-50/60 dark:border-blue-500 dark:bg-blue-950/30'
              : 'border-slate-200 dark:border-slate-700'
          } ${s.available && !disabled ? 'cursor-pointer' : 'opacity-60'}`}
        >
          <input
            type="radio"
            name="salepilot-shop"
            checked={value === s.id}
            disabled={!s.available || disabled}
            onChange={() => onChange(s.id)}
            className="h-4 w-4 accent-blue-600"
          />
          <span className="min-w-0">
            <span className="block truncate font-medium text-slate-900 dark:text-slate-100">{s.name}</span>
            {!s.available && <span className={muted}>{s.reason ?? 'Not available'}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** What to show wherever a connection is needed and there is none. */
export function ConnectPanel({ connection, onConnect }: { connection: SalePilotConnection; onConnect: () => void }) {
  const { status, error, busy } = connection;
  if (status === 'checking') return <div className={`${card} px-6 py-10 text-center`}><p className={muted}>Checking your SalePilot connection…</p></div>;
  if (status === 'problem') {
    return (
      <Notice tone="warn" action={<button type="button" disabled={busy} onClick={connection.reload} className={secondary}><RefreshCw className="h-4 w-4" />Try again</button>}>
        {error}
      </Notice>
    );
  }
  return (
    <div className={`${card} flex flex-col items-center px-6 py-10 text-center`}>
      <Link2 className="h-8 w-8 text-slate-400 dark:text-slate-500" />
      <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
        {status === 'ended' ? 'Connect to SalePilot again' : 'Connect to SalePilot'}
      </h2>
      <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
        You sign in on SalePilot’s own page and choose to allow this app. It can see your shops and their products, and add or change products. Your password is never seen here.
      </p>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-700 dark:text-red-400">{error}</p>}
      <button type="button" disabled={busy} onClick={onConnect} className={`${primary} mt-5`}>
        <span>{busy ? 'Opening SalePilot…' : status === 'ended' ? 'Connect again' : 'Connect to SalePilot'}</span>
        <ExternalLink className="h-4 w-4" />
      </button>
    </div>
  );
}

export function SalePilotIntegrationView({ connection, onConnect, locked }: {
  connection: SalePilotConnection; onConnect: () => void; locked: boolean;
}) {
  const { status, account, stores, storeId, busy, error } = connection;
  return (
    <div className={page}>
      <Heading title="SalePilot integration" text="Connect your SalePilot account so products you check here can be added to your shop." />
      {status !== 'connected' ? (
        <>
          {account && status !== 'none' && <p className={muted}>Last connected as {account.name} ({account.email}).</p>}
          <ConnectPanel connection={connection} onConnect={onConnect} />
        </>
      ) : (
        <>
          {error && <Notice tone="bad">{error}</Notice>}
          <section className={`${card} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />Connected
              </p>
              <p className="mt-1.5 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{account?.name}</p>
              <p className={`truncate ${muted}`}>{account?.email}</p>
            </div>
            <ConfirmButton label="Disconnect" confirm="Disconnect SalePilot" onConfirm={connection.disconnect} disabled={busy || locked} />
          </section>
          <section className={`${card} p-5`}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100"><Store className="h-4 w-4" />Shop to import into</h2>
                <p className={`mt-1 ${muted}`}>{!storeId ? 'Choose the shop new imports start with.' : stores.length > 1 ? 'New imports start with this shop. You can pick another each time.' : 'New imports go to this shop.'}</p>
              </div>
              <button type="button" disabled={busy} onClick={connection.reload} className={secondary} aria-label="Refresh shops"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /></button>
            </div>
            <StorePicker connection={connection} value={storeId} onChange={connection.chooseStore} />
          </section>
          <p className={muted}>The connection lasts up to 30 days. Signing out everywhere or changing your password in SalePilot ends it too.</p>
        </>
      )}
    </div>
  );
}
