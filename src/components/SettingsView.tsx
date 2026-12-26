import { ReactNode } from 'react';
import { ConfirmButton, Heading, card, muted, page, secondary } from './import/ui';

function Item({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 max-w-xl">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        <p className={`mt-0.5 ${muted}`}>{text}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}

export function SettingsView({ theme, onTheme, sessionCount, jobCount, onClearSessions, onClearJobs, onIntegration, connected, busy }: {
  theme: 'light' | 'dark'; onTheme: () => void; sessionCount: number; jobCount: number;
  onClearSessions: () => void; onClearJobs: () => void; onIntegration: () => void; connected: boolean; busy: boolean;
}) {
  return (
    <div className={page}>
      <Heading title="Settings" />
      <ul className={`${card} divide-y divide-slate-200 dark:divide-slate-800`}>
        <Item title="Appearance" text={theme === 'dark' ? 'Dark theme' : 'Light theme'}>
          <button type="button" onClick={onTheme} className={secondary}>Use {theme === 'dark' ? 'light' : 'dark'} theme</button>
        </Item>
        <Item title="SalePilot" text={connected ? 'Connected' : 'Not connected'}>
          <button type="button" onClick={onIntegration} className={secondary}>{connected ? 'Manage connection' : 'Connect'}</button>
        </Item>
        <Item title="Your data" text="Photos are read on this device and are never uploaded. When you import, only the products you approve are sent to your SalePilot shop.">
          <span />
        </Item>
        <Item title="Extracted documents" text={`${sessionCount} saved on this device`}>
          <ConfirmButton disabled={busy || sessionCount === 0} label="Delete all" confirm="Delete all documents" onConfirm={onClearSessions} />
        </Item>
        <Item title="Import history" text={`${jobCount} saved on this device. Unfinished imports are deleted too. Products already in your shop stay there.`}>
          <ConfirmButton disabled={busy || jobCount === 0} label="Delete all" confirm="Delete all imports" onConfirm={onClearJobs} />
        </Item>
      </ul>
    </div>
  );
}
