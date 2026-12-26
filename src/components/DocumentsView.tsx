import { FileSearch } from 'lucide-react';
import { useState } from 'react';
import { SessionSummary } from '../types/ocr';
import { SessionList } from './SessionList';
import { Heading, card, field, muted, page, primary } from './import/ui';

export function DocumentsView({ sessions, onOpen, onDelete, onImport, onNew }: {
  sessions: SessionSummary[]; onOpen: (id: string) => void; onDelete: (id: string) => void; onImport: (id: string) => void; onNew: () => void;
}) {
  const [query, setQuery] = useState('');
  const shown = sessions.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className={page}>
      <Heading title="Extracted documents" text="Pages you have read on this device. Open one to edit or export it, or import its products to SalePilot." />
      {sessions.length === 0 ? (
        <div className={`${card} flex flex-col items-center px-6 py-12 text-center`}>
          <FileSearch className="h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">Nothing here yet</p>
          <button type="button" onClick={onNew} className={`${primary} mt-4`}>New OCR session</button>
        </div>
      ) : (
        <>
          {sessions.length > 5 && <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find by name" aria-label="Find documents" className={`${field} w-full sm:max-w-xs`} />}
          {shown.length > 0 ? <SessionList sessions={shown} onOpen={onOpen} onDelete={onDelete} onImport={onImport} /> : <p className={muted}>Nothing matches that search.</p>}
        </>
      )}
    </div>
  );
}
