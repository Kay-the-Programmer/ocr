import {
  Cpu,
  Download,
  FileSearch,
  Files,
  History,
  LayoutDashboard,
  Link2,
  Menu,
  Moon,
  MoreHorizontal,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ScanText,
  Settings,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_OCR_CONFIG,
  DocumentItem,
  ExtractedTable,
  OCRConfig,
  PreprocessingOptions,
  ProcessingSession,
  SessionSummary,
  WorkspaceView,
} from './types/ocr';
import {
  BatchProcessingService,
  BatchRunState,
  ImageImportService,
  LocalStorageService,
  generateId,
} from './services';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { ImportHistoryView } from './components/import/ImportHistoryView';
import { ImportWorkspace, UploadExtras } from './components/import/ImportWorkspace';
import { SalePilotIntegrationView } from './components/import/SalePilotIntegrationView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProcessingWorkspace } from './components/ProcessingWorkspace';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ResultsWorkspace } from './components/ResultsWorkspace';
import { SettingsView } from './components/SettingsView';
import { UploadWorkspace } from './components/UploadWorkspace';
import { useImportJob } from './hooks/useImportJob';
import { connectReturn, useSalePilot } from './hooks/useSalePilot';

const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);

function createEmptySession(config: OCRConfig = DEFAULT_OCR_CONFIG): ProcessingSession {
  const now = Date.now();
  return {
    id: generateId('sess'),
    name: `OCR Session ${new Date(now).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    })}`,
    createdAt: now,
    updatedAt: now,
    config: { ...config, languages: [...config.languages] },
    documents: [],
  };
}

const TITLES: Record<WorkspaceView, string> = {
  dashboard: 'Dashboard',
  upload: 'Upload',
  processing: 'Processing',
  results: 'Results',
  documents: 'Extracted Documents',
  import: 'Product Import',
  integration: 'SalePilot Integration',
  history: 'Import History',
  settings: 'Settings',
};
const SESSION_VIEWS: WorkspaceView[] = ['upload', 'processing', 'results'];

export default function App() {
  const [view, setView] = useState<WorkspaceView>('dashboard');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [session, setSession] = useState<ProcessingSession>(() =>
    createEmptySession()
  );
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [batchState, setBatchState] = useState<BatchRunState>('idle');
  const [showExport, setShowExport] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const imports = useImportJob();
  const connection = useSalePilot();

  const batchRef = useRef<BatchProcessingService>(new BatchProcessingService());
  const saveTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<ProcessingSession>(session);
  sessionRef.current = session;
  // What the user chose for their own sessions. Imports straighten pages by
  // default, and that should not quietly become everyone's setting.
  const ownConfigRef = useRef<OCRConfig>(session.config);
  if (session.id !== imports.job?.sessionId) ownConfigRef.current = session.config;

  // Apply Tailwind v4 .dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Load preferences & session summaries from IndexedDB
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [prefs, list] = await Promise.all([
          LocalStorageService.loadPreferences(),
          LocalStorageService.listSessionSummaries(),
        ]);
        if (!active) return;
        setTheme(prefs.theme);
        setSidebarCollapsed(prefs.sidebarCollapsed);
        setSession((prev) =>
          prev.documents.length === 0
            ? { ...prev, config: { ...prefs.defaultConfig } }
            : prev
        );
        setSessions(list);
      } finally {
        if (active) setPrefsLoaded(true);
      }
    })();

    return () => {
      active = false;
      batchRef.current.dispose();
    };
  }, []);

  // Persist preferences when changed
  useEffect(() => {
    if (!prefsLoaded) return;
    LocalStorageService.savePreferences({
      theme,
      sidebarCollapsed,
      defaultConfig: ownConfigRef.current,
    }).catch(() => {
      // Ignore quota errors silently
    });
  }, [theme, sidebarCollapsed, session.config, prefsLoaded]);

  // Debounced auto-save session to IndexedDB whenever it has documents or already exists
  const pendingSaveRef = useRef<ProcessingSession | null>(null);
  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const waiting = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!waiting) return;
    try {
      await LocalStorageService.saveSession(waiting);
      const updatedList = await LocalStorageService.listSessionSummaries();
      setSessions(updatedList);
    } catch {
      // Handle IndexedDB quota gracefully
    }
  }, []);
  const scheduleSave = useCallback((nextSession: ProcessingSession, forceSave = false) => {
    if (!forceSave && nextSession.documents.length === 0) return;
    pendingSaveRef.current = nextSession;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(flushSave, 350);
  }, [flushSave]);

  const updateSession = useCallback(
    (updater: (prev: ProcessingSession) => ProcessingSession) => {
      setSession((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  /** Pages being read, and products being sent, belong to what is open now. */
  const isBusy = () => {
    const why = batchState === 'running'
      ? 'Pages are still being read. Wait for them to finish, or cancel.'
      : imports.running
      ? 'Products are still being imported. Wait for that to finish.'
      : null;
    setBusyNote(why);
    return why !== null;
  };

  const goTo = (next: WorkspaceView) => {
    setView(next);
    setBusyNote(null);
    setMobileMenuOpen(false);
  };

  /** Make the pages of an import the current session. */
  const loadSessionFor = async (id: string, name: string) => {
    if (sessionRef.current.id === id) return;
    await flushSave();
    const loaded = await LocalStorageService.getSession(id);
    setSession(loaded ?? { ...createEmptySession(ownConfigRef.current), id, name });
    setActiveDocId(null);
    setBatchState('idle');
  };

  const handleNewImport = async () => {
    if (isBusy()) return;
    await Promise.all([flushSave(), imports.flush().catch(() => {})]);
    const next = {
      ...createEmptySession({ ...ownConfigRef.current, autoDeskew: true }),
      name: `Stock import ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
    };
    setSession(next);
    setActiveDocId(null);
    setBatchState('idle');
    imports.create({ sessionId: next.id, name: next.name });
    goTo('import');
  };

  const handleOpenImport = async (id: string) => {
    if (imports.job?.id !== id && isBusy()) return;
    const job = await imports.open(id);
    if (!job) return;
    await loadSessionFor(job.sessionId, job.name);
    goTo('import');
  };

  /** Import from pages that have already been read. */
  const handleImportSession = async (id: string) => {
    const going = imports.jobs.find((j) => j.sessionId === id && !j.finishedAt);
    if (going) return handleOpenImport(going.id);
    if (isBusy()) return;
    const name = sessions.find((s) => s.id === id)?.name ?? 'Stock import';
    await Promise.all([loadSessionFor(id, name), imports.flush().catch(() => {})]);
    imports.create({ sessionId: id, name });
    imports.update(() => ({ stage: 3 }));
    goTo('import');
  };

  const handleShowImport = async () => {
    if (imports.job && imports.job.sessionId !== session.id) {
      if (batchState === 'running') return void isBusy();
      await loadSessionFor(imports.job.sessionId, imports.job.name);
    }
    goTo('import');
  };

  const handleConnect = async (returnTo: string) => {
    try {
      await Promise.all([flushSave(), imports.flush()]);
    } catch {
      return; // the reason is on screen; leaving now would lose the changes
    }
    await connection.connect(returnTo);
  };

  // Back from SalePilot's "allow this app?" page: carry on where they were.
  const openImportRef = useRef(handleOpenImport);
  openImportRef.current = handleOpenImport;
  useEffect(() => {
    connectReturn().then((back) => {
      if (!back) return;
      if (back.returnTo.startsWith('import:')) openImportRef.current(back.returnTo.slice(7));
      else setView('integration');
    });
  }, []);

  const handleNewSession = async () => {
    if (isBusy()) return;
    await flushSave();
    setSession(createEmptySession(ownConfigRef.current));
    setActiveDocId(null);
    setBatchState('idle');
    setView('upload');
    setMobileMenuOpen(false);
  };

  const handleOpenSession = async (id: string) => {
    if (session.id !== id && isBusy()) return;
    await flushSave();
    const loaded = await LocalStorageService.getSession(id);
    if (!loaded) return;
    setSession(loaded);
    const firstCompleted = loaded.documents.find((d) => d.status === 'completed');
    setActiveDocId(firstCompleted?.id ?? loaded.documents[0]?.id ?? null);
    setBatchState('idle');
    setView(firstCompleted ? 'results' : 'upload');
    setMobileMenuOpen(false);
  };

  const handleDeleteSession = async (id: string) => {
    if (session.id === id && isBusy()) return;
    if (pendingSaveRef.current?.id === id) pendingSaveRef.current = null;
    await LocalStorageService.deleteSession(id);
    const list = await LocalStorageService.listSessionSummaries();
    setSessions(list);
    if (session.id === id) {
      setSession(createEmptySession(ownConfigRef.current));
      setActiveDocId(null);
    }
  };

  const handleAddDocuments = useCallback(
    (docs: DocumentItem[]) => {
      updateSession((prev) => ({
        ...prev,
        documents: [...prev.documents, ...docs],
      }));
    },
    [updateSession]
  );

  const handleLoadSample = async (kind: 'invoice' | 'ledger' | 'report') => {
    if (view === 'dashboard') {
      if (isBusy()) return;
      await flushSave();
    }
    setLoadingSample(kind);
    try {
      const sample = await ImageImportService.createSampleDocument(
        kind,
        view === 'dashboard' ? 0 : session.documents.length
      );
      if (view === 'dashboard') {
        const nextSession: ProcessingSession = {
          ...createEmptySession(ownConfigRef.current),
          name:
            kind === 'invoice'
              ? 'Sample Invoice'
              : kind === 'ledger'
              ? 'Sample Borderless Summary'
              : 'Sample Multi-Table Report',
          documents: [sample],
        };
        setSession(nextSession);
        scheduleSave(nextSession);
        setActiveDocId(sample.id);
        setBatchState('idle');
        setView('processing');
      } else {
        handleAddDocuments([sample]);
      }
    } finally {
      setLoadingSample(null);
    }
  };

  const handleReorderDocuments = (fromIndex: number, toIndex: number) => {
    updateSession((prev) => {
      const list = [...prev.documents];
      const [moved] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, moved);
      return {
        ...prev,
        documents: list.map((d, idx) => ({ ...d, order: idx })),
      };
    });
  };

  const handleUpdatePreprocessing = (
    id: string,
    opts: PreprocessingOptions,
    previewUrl?: string,
    thumbUrl?: string
  ) => {
    updateSession((prev) => ({
      ...prev,
      documents: prev.documents.map((d) =>
        d.id === id
          ? {
              ...d,
              preprocessing: { ...opts },
              processedDataUrl: previewUrl ?? d.processedDataUrl,
              processedThumbnailDataUrl: thumbUrl ?? d.processedThumbnailDataUrl,
            }
          : d
      ),
    }));
  };

  const handleApplyPreprocessingAll = (opts: PreprocessingOptions) => {
    updateSession((prev) => ({
      ...prev,
      documents: prev.documents.map((d) => ({
        ...d,
        preprocessing: { ...opts },
        processedDataUrl: undefined,
        processedThumbnailDataUrl: undefined,
      })),
    }));
  };

  const runBatch = async (onlyIds?: string[]) => {
    const current = sessionRef.current;
    if (current.documents.length === 0) return;

    await batchRef.current.processQueue(
      current.documents,
      current.config,
      {
        onDocumentUpdate: (docId, patch) => {
          updateSession((prev) => ({
            ...prev,
            documents: prev.documents.map((d) =>
              d.id === docId ? { ...d, ...patch } : d
            ),
          }));
        },
        onBatchStateChange: (state) => {
          setBatchState(state);
          if (state === 'completed') {
            const firstDone = sessionRef.current.documents.find(
              (d) => d.status === 'completed'
            );
            if (firstDone && !activeDocId) {
              setActiveDocId(firstDone.id);
            }
          }
        },
      },
      onlyIds
    );
  };

  const handleReprocessAll = () => {
    updateSession((prev) => ({
      ...prev,
      documents: prev.documents.map((d) => ({
        ...d,
        status: 'queued',
        progress: 0,
        statusMessage: 'Queued for reprocessing',
        error: undefined,
      })),
    }));
    window.setTimeout(() => {
      runBatch(sessionRef.current.documents.map((d) => d.id));
    }, 30);
  };

  const handleRetryFailed = () => {
    const failedIds = session.documents
      .filter((d) => d.status === 'failed' || d.status === 'cancelled')
      .map((d) => d.id);
    if (failedIds.length > 0) runBatch(failedIds);
  };

  const completedCount = session.documents.filter(
    (d) => d.status === 'completed'
  ).length;

  type NavItem = {
    id: WorkspaceView;
    label: string;
    Icon: typeof LayoutDashboard;
    count?: number;
    onSelect?: () => void;
    nested?: boolean;
  };
  const inSession = SESSION_VIEWS.includes(view);
  const sessionItems: NavItem[] = [
    {
      id: 'upload',
      label: 'Upload',
      Icon: Upload,
      count: session.documents.length || undefined,
      nested: true,
    },
    {
      id: 'processing',
      label: 'Processing',
      Icon: Cpu,
      count: batchState === 'running' ? session.documents.length : undefined,
      nested: true,
    },
    {
      id: 'results',
      label: 'Results',
      Icon: FileSearch,
      count: completedCount || undefined,
      nested: true,
    },
  ];
  const navItems: (NavItem & { key?: string })[] = [
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'new', id: 'upload', label: 'New OCR Session', Icon: ScanText, onSelect: handleNewSession },
    // The session that is open, and its three steps
    ...(inSession || session.documents.length > 0 ? sessionItems : []),
    { id: 'documents', label: 'Extracted Documents', Icon: Files, count: sessions.length || undefined },
    { id: 'import', label: 'Product Import', Icon: PackagePlus, onSelect: handleShowImport },
    { id: 'integration', label: 'SalePilot Integration', Icon: Link2 },
    { id: 'history', label: 'Import History', Icon: History, count: imports.jobs.length || undefined },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];
  const mobileItems: { label: string; Icon: typeof LayoutDashboard; active: boolean; onSelect: () => void }[] = [
    { label: 'Dashboard', Icon: LayoutDashboard, active: view === 'dashboard', onSelect: () => goTo('dashboard') },
    { label: 'OCR', Icon: ScanText, active: inSession, onSelect: () => goTo(completedCount > 0 ? 'results' : 'upload') },
    { label: 'Import', Icon: PackagePlus, active: view === 'import', onSelect: handleShowImport },
    { label: 'Documents', Icon: Files, active: view === 'documents', onSelect: () => goTo('documents') },
    { label: 'More', Icon: MoreHorizontal, active: ['integration', 'history', 'settings'].includes(view), onSelect: () => setMobileMenuOpen(true) },
  ];

  const renderUpload = (extras?: UploadExtras) => (
    <UploadWorkspace
      sessionName={session.name}
      documents={session.documents}
      onRenameSession={(name) => {
        updateSession((prev) => ({ ...prev, name }));
        if (extras) imports.update(() => ({ name }));
      }}
      onAddDocuments={handleAddDocuments}
      onRemoveDocument={(id) =>
        updateSession((prev) => ({
          ...prev,
          documents: prev.documents
            .filter((d) => d.id !== id)
            .map((d, idx) => ({ ...d, order: idx })),
        }))
      }
      onClearBatch={() => {
        const alreadySaved = sessions.some((s) => s.id === session.id);
        setSession((prev) => {
          const next = { ...prev, documents: [], updatedAt: Date.now() };
          if (alreadySaved) scheduleSave(next, true);
          return next;
        });
        setActiveDocId(null);
      }}
      onReorderDocuments={handleReorderDocuments}
      onUpdatePreprocessing={handleUpdatePreprocessing}
      onApplyPreprocessingAll={handleApplyPreprocessingAll}
      onProceedToProcessing={extras?.onProceed ?? (() => setView('processing'))}
      spreadsheets={extras?.spreadsheets}
      proceedLabel={extras?.proceedLabel}
      onLoadSample={handleLoadSample}
    />
  );

  const renderProcessing = (onContinue?: () => void) => (
    <ProcessingWorkspace
      documents={session.documents}
      config={session.config}
      batchState={batchState}
      onUpdateConfig={(patch) =>
        updateSession((prev) => ({
          ...prev,
          config: { ...prev.config, ...patch },
        }))
      }
      onStartBatch={() => runBatch()}
      onPauseBatch={() => batchRef.current.pause()}
      onCancelBatch={async () => {
        setBatchState('cancelled');
        await batchRef.current.cancel();
      }}
      onRetryFailed={handleRetryFailed}
      onReprocessAll={handleReprocessAll}
      onRetrySingle={(id) => runBatch([id])}
      onViewResults={(id) => {
        if (onContinue) return onContinue();
        if (id) setActiveDocId(id);
        setView('results');
      }}
      resultsLabel={onContinue ? 'Continue' : undefined}
    />
  );

  const renderSidebarContent = (compact: boolean) => (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div
        className={`flex h-16 items-center border-b border-slate-200 px-4 dark:border-slate-800 ${
          compact ? 'justify-center' : 'justify-between'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setView('dashboard');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sky-400 dark:bg-sky-500/15 dark:text-sky-400">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <line x1="3" y1="9" x2="21" y2="9" />
              <line x1="3" y1="15" x2="21" y2="15" />
              <line x1="10" y1="9" x2="10" y2="21" />
            </svg>
          </span>
          {!compact && (
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              OptiTable
            </span>
          )}
        </button>

        {!compact && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3" aria-label="Workspace sections">
        {navItems.map(({ key, id, label, Icon, count, onSelect, nested }) => {
          const active = view === id && !key;
          return (
            <button
              key={key ?? id}
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                (onSelect ?? (() => goTo(id)))();
              }}
              title={compact ? label : undefined}
              className={`flex w-full items-center rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                compact ? 'justify-center px-0' : `justify-between ${nested ? 'pl-9' : ''}`
              } ${
                active
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" />
                {!compact && <span>{label}</span>}
              </span>
              {!compact && count !== undefined && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    active
                      ? 'text-slate-300 dark:text-slate-600'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Utilities */}
      <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
        {compact && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            className="hidden h-9 w-full items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        <PWAInstallButton compact={compact} />

        <button
          type="button"
          onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className={`flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap ${
            compact ? 'justify-center px-0' : ''
          }`}
        >
          {theme === 'light' ? (
            <Moon className="h-4 w-4 shrink-0" />
          ) : (
            <Sun className="h-4 w-4 shrink-0" />
          )}
          {!compact && (
            <span>{theme === 'light' ? 'Dark theme' : 'Light theme'}</span>
          )}
        </button>

        {!compact && (
          <p className="flex items-center gap-1.5 px-1 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Photos are read on this device</span>
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200 bg-white transition-[width] duration-200 lg:block dark:border-slate-800 dark:bg-slate-900 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl pb-safe pt-safe dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-2 top-2.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Workspace Top Bar (52px mobile, 64px desktop) */}
        <header className="pt-safe flex h-13 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-2 backdrop-blur-md lg:h-16 lg:gap-4 lg:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-1.5 lg:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {TITLES[view]}
              </span>
              {(inSession || (view === 'import' && imports.job)) && (
                <>
                  <span className="hidden text-slate-300 sm:inline dark:text-slate-600" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden truncate text-slate-500 sm:inline dark:text-slate-400">
                    {session.name}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 lg:gap-2.5">
            {completedCount > 0 && (view === 'upload' || view === 'processing') && (
              <button
                type="button"
                onClick={() => setShowExport(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle color theme"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {theme === 'light' ? (
                <Moon className="h-4.5 w-4.5" />
              ) : (
                <Sun className="h-4.5 w-4.5" />
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Viewport (clears bottom tab bar on mobile) */}
        <main className="min-h-0 flex-1 overflow-y-auto pb-20 lg:pb-0">
          {busyNote && (
            <p role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 sm:px-6 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {busyNote}
            </p>
          )}

          {inSession && (
            <nav aria-label="Session steps" className="flex border-b border-slate-200 bg-white px-2 lg:hidden dark:border-slate-800 dark:bg-slate-900">
              {sessionItems.map(({ id, label, count }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={view === id ? 'page' : undefined}
                  onClick={() => goTo(id)}
                  className={`min-h-[44px] flex-1 border-b-2 text-xs font-medium ${
                    view === id
                      ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                  {count !== undefined && <span className="ml-1 tabular-nums opacity-70">{count}</span>}
                </button>
              ))}
            </nav>
          )}

          {view === 'documents' && (
            <DocumentsView
              sessions={sessions}
              onOpen={handleOpenSession}
              onDelete={handleDeleteSession}
              onImport={handleImportSession}
              onNew={handleNewSession}
            />
          )}

          {view === 'import' && (
            <ImportWorkspace
              imports={imports}
              connection={connection}
              documents={imports.job?.sessionId === session.id ? session.documents : []}
              reading={batchState === 'running'}
              renderUpload={renderUpload}
              renderProcessing={renderProcessing}
              onConnect={handleConnect}
              onNew={handleNewImport}
              onOpen={handleOpenImport}
              onDocuments={() => goTo('documents')}
            />
          )}

          {view === 'integration' && (
            <SalePilotIntegrationView
              connection={connection}
              locked={imports.running}
              onConnect={() => handleConnect('integration')}
            />
          )}

          {view === 'history' && (
            <ImportHistoryView
              jobs={imports.jobs}
              onOpen={handleOpenImport}
              onDelete={imports.remove}
              onNew={handleNewImport}
              disabled={imports.running}
            />
          )}

          {view === 'settings' && (
            <SettingsView
              theme={theme}
              onTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              sessionCount={sessions.length}
              jobCount={imports.jobs.length}
              connected={connection.status === 'connected'}
              busy={batchState === 'running' || imports.running}
              onIntegration={() => goTo('integration')}
              onClearSessions={async () => {
                await flushSave();
                await LocalStorageService.clearAllData();
                setSessions([]);
                setSession(createEmptySession(ownConfigRef.current));
                setActiveDocId(null);
              }}
              onClearJobs={async () => {
                for (const j of imports.jobs) await imports.remove(j.id);
              }}
            />
          )}

          {view === 'dashboard' && (
            <DashboardView
              sessions={sessions}
              onNewSession={handleNewSession}
              onOpenSession={handleOpenSession}
              onDeleteSession={handleDeleteSession}
              onImportSession={handleImportSession}
              onImportProducts={() => (imports.jobs.some((j) => !j.finishedAt) ? imports.close().then(() => goTo('import')) : handleNewImport())}
              onLoadSample={handleLoadSample}
              loadingSample={loadingSample}
            />
          )}

          {view === 'upload' && renderUpload()}

          {view === 'processing' && renderProcessing()}

          {view === 'results' && (
            <ResultsWorkspace
              documents={session.documents}
              activeDocId={activeDocId}
              config={session.config}
              onSelectDoc={setActiveDocId}
              onUpdateDocumentText={(docId, editedText) =>
                updateSession((prev) => ({
                  ...prev,
                  documents: prev.documents.map((d) =>
                    d.id === docId && d.result
                      ? { ...d, result: { ...d.result, editedText } }
                      : d
                  ),
                }))
              }
              onUpdateDocumentTables={(docId, tables: ExtractedTable[], nonTableText) =>
                updateSession((prev) => ({
                  ...prev,
                  documents: prev.documents.map((d) =>
                    d.id === docId && d.result
                      ? {
                          ...d,
                          result: {
                            ...d.result,
                            tables,
                            ...(nonTableText !== undefined ? { nonTableText } : {}),
                          },
                        }
                      : d
                  ),
                }))
              }
              onOpenExport={() => setShowExport(true)}
              onGoToUpload={() => setView('upload')}
              onGoToProcessing={() => setView('processing')}
            />
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="grid h-14 grid-cols-5 items-center">
          {mobileItems.map(({ label, Icon, active, onSelect }) => (
            <button
              key={label}
              type="button"
              onClick={onSelect}
              className={`relative flex h-full min-h-[48px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 active:text-slate-900 dark:text-slate-400 dark:active:text-slate-100'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="leading-none">{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {showExport && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 text-sm font-medium text-white backdrop-blur-xs">
              Loading export options…
            </div>
          }
        >
          <ExportModal
            sessionName={session.name}
            documents={session.documents}
            onClose={() => setShowExport(false)}
          />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}
