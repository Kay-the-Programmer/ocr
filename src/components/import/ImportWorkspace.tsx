import { ArrowLeft, ArrowRight, Check, FileSearch, PackagePlus, X } from 'lucide-react';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentItem } from '../../types/ocr';
import { ImportJob, ImportStage, SourceTable } from '../../types/import';
import { ImportJobs, isLocked } from '../../hooks/useImportJob';
import { SalePilotConnection } from '../../hooks/useSalePilot';
import { ColumnMappingService } from '../../services/import/ColumnMappingService';
import { ProductExtractionService } from '../../services/import/ProductExtractionService';
import { SourceTableService } from '../../services/import/SourceTableService';
import { NotConnectedError } from '../../services/salepilot/SalePilotAuthService';
import { salePilot } from '../../services/salepilot/SalePilotConnector';
import { ProductMatch, SalePilotDuplicateDetectionService as Duplicates } from '../../services/salepilot/SalePilotDuplicateDetectionService';
import { SalePilotValidationService } from '../../services/salepilot/SalePilotValidationService';
import { CompareStage } from './CompareStage';
import { JobList } from './ImportHistoryView';
import { MappingStage } from './MappingStage';
import { ReviewFilter, ReviewStage } from './ReviewStage';
import { RunStage } from './RunStage';
import { Heading, Notice, card, link, muted, page, plural, primary, secondary } from './ui';

const STEPS = ['Add pages', 'Read pages', 'Match columns', 'Check products', 'Compare', 'Import'];
const INTRO = [
  '', '',
  'Tell us what each column holds. We have suggested what we could.',
  'Correct anything that was misread, and untick what should not be imported. Empty boxes are details the page did not have.',
  'See which products your shop already has, and choose what happens to them.',
  '',
];

export interface UploadExtras {
  spreadsheets: { names: { id: string; name: string }[]; onAdd: (files: File[]) => Promise<void>; onRemove: (id: string) => void };
  proceedLabel: string;
  onProceed: () => void;
}

interface Props {
  imports: ImportJobs;
  connection: SalePilotConnection;
  documents: DocumentItem[];
  reading: boolean;
  renderUpload: (extras: UploadExtras) => ReactNode;
  renderProcessing: (onContinue: () => void) => ReactNode;
  onConnect: (returnTo: string) => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDocuments: () => void;
}

const rowsKeyFor = (job: ImportJob) => `${job.tablesKey}|${JSON.stringify(job.layouts.map((l) => l.mapping))}`;

/** Suggest columns again, keeping what the user already set for the same headings. */
function layoutsAgain(tables: SourceTable[], before: ImportJob['layouts']) {
  return ColumnMappingService.layoutsFor(tables).map((l) => {
    const old = before.find((b) => b.headers.join('\n') === l.headers.join('\n') && b.mapping.length === l.mapping.length);
    return old ? { ...l, mapping: old.mapping, guessed: old.guessed } : l;
  });
}

export function ImportWorkspace(props: Props) {
  const { imports, onNew, onOpen, onDocuments } = props;
  if (imports.job) return <Workspace key={imports.job.id} {...props} job={imports.job} />;
  const unfinished = imports.jobs.filter((j) => !j.finishedAt);
  return (
    <div className={page}>
      <Heading title="Import products to SalePilot" text="Photograph your stock book or add a spreadsheet, check what was found, and add it to your shop.">
        <button type="button" onClick={onNew} className={primary}><PackagePlus className="h-4 w-4" />Start a new import</button>
      </Heading>
      {imports.saveError && <Notice tone="bad">{imports.saveError}</Notice>}
      {unfinished.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-slate-100">Carry on</h2>
          <JobList jobs={unfinished} onOpen={onOpen} onDelete={imports.remove} disabled={false} />
        </section>
      )}
      <section className={`${card} p-5`}>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
              <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">{i + 1}</span>{s}
            </li>
          ))}
        </ol>
      </section>
      <button type="button" onClick={onDocuments} className={`${link} inline-flex min-h-[44px] items-center gap-2`}><FileSearch className="h-4 w-4" />Use pages you have already read</button>
    </div>
  );
}

function Workspace({ job, imports, connection, documents, reading, renderUpload, renderProcessing, onConnect, onNew }: Props & { job: ImportJob }) {
  const { update, running } = imports;
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [shop, setShop] = useState<{ matches: Map<string, ProductMatch[]>; categories: string[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);

  const tables = useMemo(() => [...SourceTableService.fromDocuments(documents), ...job.spreadsheets], [documents, job.spreadsheets]);
  const key = useMemo(() => ColumnMappingService.keyFor(tables), [tables]);
  const checks = useMemo(() => SalePilotValidationService.check(job.rows), [job.rows]);
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of [...(shop?.categories ?? []), ...job.rows.map((r) => r.values.category.trim())]) if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [job.rows, shop]);

  // ── How far this import can go ────────────────────────────────────────────
  // Once anything is in the shop the rows are what counts, not the pages.
  const started = job.rows.some(isLocked);
  const frozen = started || (tables.length === 0 && job.rows.length > 0);
  const columnsCurrent = frozen || (key === job.tablesKey && job.layouts.length > 0);
  const named = job.layouts.some((l) => l.mapping.includes('name'));
  const rowsCurrent = job.rows.length > 0 && (frozen || (columnsCurrent && job.rowsKey === rowsKeyFor(job)));
  const active = job.rows.filter((r) => r.selected);
  const invalid = active.filter((r) => !isLocked(r) && checks.get(r.id)?.level === 'invalid');
  const undecided = active.filter((r) => !isLocked(r) && !r.decision).length;
  const twice = Duplicates.updatedTwice(job.rows).size;

  const furthest: ImportStage = rowsCurrent
    ? active.length === 0 || invalid.length > 0 ? 4 : undecided > 0 || twice > 0 || !job.storeId ? 5 : 6
    : tables.length > 0 ? 3 : documents.length > 0 ? 2 : 1;
  const stage = Math.min(job.stage, furthest) as ImportStage;

  useEffect(() => {
    if (stage === 3 && !columnsCurrent) update((j) => ({ tablesKey: key, layouts: layoutsAgain(tables, j.layouts) }));
  }, [stage, columnsCurrent, key, tables, update]);

  const open = useCallback((n: ImportStage) => {
    update(() => ({ stage: n }));
    setMessage(null);
    topRef.current?.scrollIntoView({ block: 'start' });
  }, [update]);

  const makeRows = () => {
    const { rows, merged } = ProductExtractionService.extract(tables, job.layouts);
    setAsking(false);
    if (rows.length === 0) return setMessage('No products were found with these columns. Check which one holds the product name.');
    update((j) => ({ rows, merged, edited: false, rowsKey: rowsKeyFor(j) }));
    setFilter('all');
    open(4);
  };
  const go = (n: ImportStage) => {
    if (n >= 4 && !rowsCurrent) {
      if (job.edited && job.rows.length > 0) return setAsking(true);
      return makeRows();
    }
    setAsking(false);
    if (n === 4) setFilter(invalid.length > 0 ? 'invalid' : 'all');
    open(n);
  };

  // ── The shop's own products ───────────────────────────────────────────────
  const storeOk = connection.status === 'connected' && connection.stores.some((s) => s.id === job.storeId && s.available);
  const request = useRef(0);
  const compare = useCallback(async () => {
    const mine = ++request.current;
    setLoading(true);
    setLoadError(null);
    setShop(null);
    try {
      const products = await salePilot.listProducts(job.storeId!);
      if (mine !== request.current) return;
      update((j) => {
        const matches = Duplicates.findMatches(j.rows.filter((r) => r.selected && !isLocked(r)), products);
        setShop({ matches, categories: products.map((p) => p.category?.trim() ?? '') });
        return { rows: Duplicates.settle(j.rows, matches) };
      });
    } catch (e) {
      if (mine !== request.current) return;
      if (e instanceof NotConnectedError) connection.markEnded(e.message);
      else setLoadError((e as Error).message);
    } finally {
      if (mine === request.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.storeId, update]);

  useEffect(() => {
    if (stage !== 5 || connection.status !== 'connected') return;
    if (storeOk) void compare();
    else if (!started && connection.storeId !== job.storeId) {
      const s = connection.stores.find((x) => x.id === connection.storeId);
      update((j) => ({ storeId: s?.id, storeName: s?.name, rows: j.rows.map((r) => (isLocked(r) ? r : { ...r, decision: undefined })) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, connection.status, storeOk, job.storeId, compare]);

  const chooseStore = (id: string) => {
    if (id === job.storeId || started) return;
    const s = connection.stores.find((x) => x.id === id);
    // What was decided about one shop's products says nothing about another's.
    update((j) => ({ storeId: id, storeName: s?.name, rows: j.rows.map((r) => ({ ...r, decision: undefined })) }));
    setShop(null);
    if (!connection.storeId) connection.chooseStore(id);
  };

  // ── Sending ───────────────────────────────────────────────────────────────
  const start = async () => {
    const out = await imports.start();
    if (out?.reconnect) connection.markEnded(out.error);
  };
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  const connect = () => onConnect(`import:${job.id}`);
  const canOpen = (n: number) => !running && !(started && n < 3) && (n <= furthest || (n === 4 && columnsCurrent && named));
  const unread = documents.some((d) => d.status !== 'completed');
  const onlySheets = documents.length === 0 && job.spreadsheets.length > 0;
  const pageAt = (source: string) => Number(source.replace('Page ', '')) - 1;

  // What the button at the foot of the step does, or why it cannot yet.
  const next: { label: string; to: ImportStage; blocked?: string } | null =
    stage === 2 && tables.length > 0 && !reading && unread && documents.some((d) => d.status === 'completed' || d.status === 'failed') ? { label: 'Continue with the pages read so far', to: 3 }
    : stage === 3 ? { label: 'Check products', to: 4, blocked: named ? undefined : 'Choose which column holds the product name.' }
    : stage === 4 ? {
        label: 'Compare with your shop', to: 5,
        blocked: active.length === 0 ? 'Tick at least one product.' : invalid.length > 0 ? `${plural(invalid.length, 'product')} ${invalid.length === 1 ? 'needs' : 'need'} fixing first.` : undefined,
      }
    : stage === 5 ? {
        label: 'Review and import', to: 6,
        blocked: connection.status !== 'connected' ? 'Connect to SalePilot first.' : !job.storeId ? 'Choose a shop.' : loading || !shop ? 'Reading your shop’s products…'
          : undecided > 0 ? `Choose what to do with ${plural(undecided, 'product')}.` : twice > 0 ? 'Two lines update the same product.' : undefined,
      }
    : null;
  const back = started ? stage > 3 : stage > 1;

  return (
    <div ref={topRef}>
      {/* Steps */}
      <div className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
        <nav aria-label="Import steps" className="mx-auto w-full max-w-6xl px-4 py-3 sm:px-6">
          <p className="mb-2 text-xs font-medium text-slate-600 md:hidden dark:text-slate-300">Step {stage} of 6 · {STEPS[stage - 1]}</p>
          <ol className="flex gap-1.5 md:gap-3">
            {STEPS.map((label, i) => {
              const n = (i + 1) as ImportStage;
              const here = n === stage;
              const done = n < stage || (n === 6 && Boolean(job.finishedAt));
              return (
                <li key={label} className="min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={!canOpen(n) || here}
                    aria-current={here ? 'step' : undefined}
                    aria-label={`Step ${n}: ${label}${done ? ', done' : ''}`}
                    onClick={() => go(n)}
                    className="group block w-full py-1.5 text-left disabled:cursor-default"
                  >
                    <span className={`block h-1 rounded-full ${here || done ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
                    <span className={`mt-2 hidden items-center gap-1 truncate text-xs md:flex ${here ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500 group-enabled:group-hover:text-slate-900 dark:text-slate-400 dark:group-enabled:group-hover:text-slate-100'}`}>
                      {done && <Check className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />}{label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {(message || imports.saveError) && (
        <div className="mx-auto w-full max-w-6xl space-y-3 px-4 pt-5 sm:px-6">
          {imports.saveError && <Notice tone="bad">{imports.saveError}</Notice>}
          {message && <Notice tone="warn">{message}</Notice>}
        </div>
      )}

      {stage === 1 && renderUpload({
        proceedLabel: onlySheets || (documents.length > 0 && !unread) ? 'Continue' : 'Read pages',
        onProceed: () => go(onlySheets ? 3 : !unread && tables.length > 0 ? 3 : 2),
        spreadsheets: {
          names: job.spreadsheets.map((s) => ({ id: s.id, name: `${s.source} · ${plural(s.rows.length, 'row')}` })),
          onAdd: async (files) => {
            for (const f of files) {
              const found = await SourceTableService.fromSpreadsheet(f);
              update((j) => ({ spreadsheets: [...j.spreadsheets, ...found] }));
            }
          },
          onRemove: (id) => update((j) => ({ spreadsheets: j.spreadsheets.filter((s) => s.id !== id) })),
        },
      })}

      {stage === 2 && renderProcessing(() => (tables.length > 0 ? go(3) : setMessage('No products were found on these pages. Go back and try a clearer photo, taken straight on in good light.')))}

      {stage >= 3 && (
        <div className={page}>
          {stage < 6 && <Heading title={STEPS[stage - 1]} text={INTRO[stage - 1]} />}
          {stage === 3 && <MappingStage job={job} tables={tables} locked={started} onChange={(patch) => update(() => patch)} />}
          {stage === 4 && (
            <ReviewStage
              job={job} checks={checks} categories={categories} filter={filter} onFilter={setFilter} onUpdate={update}
              onPage={documents.length > 0 ? (s) => documents[pageAt(s)] && setPhoto(pageAt(s)) : undefined}
            />
          )}
          {stage === 5 && (
            <CompareStage
              job={job} connection={connection} matches={shop?.matches ?? null} loading={loading} loadError={loadError}
              onReload={compare} onConnect={connect} onStore={chooseStore}
              onRows={(change) => update((j) => ({ rows: j.rows.map(change) }))}
            />
          )}
          {stage === 6 && (
            <RunStage
              job={job} running={running} outcome={imports.outcome} onStart={start} onConnect={connect} onNew={onNew}
              onCorrect={() => { open(4); setFilter('failed'); }}
              onCompare={() => open(5)}
            />
          )}
        </div>
      )}

      {asking && (
        <div className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6">
          <Notice tone="warn" action={
            <>
              <button type="button" onClick={makeRows} className={primary}>Make the list again</button>
              <button type="button" onClick={() => setAsking(false)} className={secondary}>Not now</button>
            </>
          }>
            The pages or columns have changed. Making the list again will lose the corrections you made in “Check products”.
          </Notice>
        </div>
      )}

      {!running && (back || next) && (
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pb-8 sm:px-6">
          {back ? <button type="button" onClick={() => go((stage === 3 && onlySheets ? 1 : stage - 1) as ImportStage)} className={secondary}><ArrowLeft className="h-4 w-4" />Back</button> : <span />}
          {next && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {next.blocked && <p className={muted}>{next.blocked}</p>}
              {stage === 4 && invalid.length > 0 && (
                <>
                  <button type="button" onClick={() => setFilter('invalid')} className={secondary}>Show {invalid.length === 1 ? 'it' : 'them'}</button>
                  <button type="button" onClick={() => { const ids = new Set(invalid.map((r) => r.id)); update((j) => ({ rows: j.rows.map((r) => (ids.has(r.id) ? { ...r, selected: false } : r)), edited: true })); }} className={secondary}>Leave {invalid.length === 1 ? 'it' : 'them'} out</button>
                </>
              )}
              <button type="button" disabled={Boolean(next.blocked)} onClick={() => go(next.to)} className={primary}>{next.label}<ArrowRight className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      )}

      {photo !== null && documents[photo] && (
        <div role="dialog" aria-modal="true" aria-label={`Page ${photo + 1}`} className="fixed inset-0 z-50 flex flex-col bg-slate-950/90" onKeyDown={(e) => e.key === 'Escape' && setPhoto(null)}>
          <div className="pt-safe flex items-center justify-between px-4 py-2 text-sm font-medium text-white">
            <span>Page {photo + 1}</span>
            <button type="button" autoFocus onClick={() => setPhoto(null)} aria-label="Close page" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4"><img src={documents[photo].processedDataUrl || documents[photo].originalDataUrl} alt={`Page ${photo + 1}`} className="mx-auto max-w-none md:max-w-full" /></div>
        </div>
      )}
    </div>
  );
}
