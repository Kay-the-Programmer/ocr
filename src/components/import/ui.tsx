import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { ReactNode, useState } from 'react';

export const primary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40';
export const secondary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';
export const link = 'text-xs font-medium text-blue-600 hover:underline disabled:opacity-40 dark:text-blue-400';
export const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
export const page = 'mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:px-6 sm:py-8';
export const muted = 'text-xs text-slate-500 dark:text-slate-400';
export const field =
  'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function Heading({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">{title}</h1>
        {text && <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{children}</div>}
    </div>
  );
}

const TONES = {
  info: ['border-slate-200 bg-slate-100/70 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200', Info],
  good: ['border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200', CheckCircle2],
  warn: ['border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', AlertTriangle],
  bad: ['border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200', AlertTriangle],
} as const;

export function Notice({ tone = 'info', children, action }: { tone?: keyof typeof TONES; children: ReactNode; action?: ReactNode }) {
  const [style, Icon] = TONES[tone];
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${style}`}>
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">{children}</div>
      </div>
      {action && <div className="flex shrink-0 flex-wrap gap-2">{action}</div>}
    </div>
  );
}

/** Deleting asks once more, in place. */
export function ConfirmButton({ label, confirm, onConfirm, className = secondary, disabled }: {
  label: ReactNode; confirm: string; onConfirm: () => void; className?: string; disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" disabled={disabled} onClick={() => setAsking(true)} className={className}>{label}</button>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        autoFocus
        onClick={() => { setAsking(false); onConfirm(); }}
        className="inline-flex min-h-[44px] items-center rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700"
      >
        {confirm}
      </button>
      <button type="button" onClick={() => setAsking(false)} className={secondary}>Keep</button>
    </span>
  );
}
