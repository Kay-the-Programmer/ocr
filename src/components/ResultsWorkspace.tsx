import {
  AlertTriangle,
  Check,
  Columns2,
  Copy,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Plus,
  Redo2,
  RefreshCw,
  Search,
  Table2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DocumentItem,
  ExtractedTable,
  OCRConfig,
  OCRWord,
  ResultsSubView,
} from '../types/ocr';
import { ImagePreprocessingService } from '../services/ImagePreprocessingService';
import { TableDetectionService } from '../services/TableDetectionService';
import {
  TextEditingService,
  TextHistoryState,
} from '../services/TextEditingService';
import { TableEditor } from './TableEditor';

interface ResultsWorkspaceProps {
  documents: DocumentItem[];
  activeDocId: string | null;
  config: OCRConfig;
  onSelectDoc: (id: string) => void;
  onUpdateDocumentText: (docId: string, editedText: string) => void;
  onUpdateDocumentTables: (
    docId: string,
    tables: ExtractedTable[],
    nonTableText?: string
  ) => void;
  onOpenExport: () => void;
  onGoToUpload: () => void;
  onGoToProcessing: () => void;
}

export function ResultsWorkspace({
  documents,
  activeDocId,
  config,
  onSelectDoc,
  onUpdateDocumentText,
  onUpdateDocumentTables,
  onOpenExport,
  onGoToUpload,
  onGoToProcessing,
}: ResultsWorkspaceProps) {
  const completedDocs = useMemo(
    () => documents.filter((d) => d.status === 'completed' && d.result),
    [documents]
  );
  const activeDoc =
    completedDocs.find((d) => d.id === activeDocId) ?? completedDocs[0] ?? null;

  const [subView, setSubView] = useState<ResultsSubView>('split');
  const [splitRightMode, setSplitRightMode] = useState<'text' | 'tables'>('text');
  const [combinedMode, setCombinedMode] = useState(false);

  // Image inspection controls
  const [zoom, setZoom] = useState(1);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showTableBoxes, setShowTableBoxes] = useState(true);
  const [useProcessedImg, setUseProcessedImg] = useState(true);
  const [selectedWord, setSelectedWord] = useState<OCRWord | null>(null);

  // Text editor controls
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const findCursorRef = useRef<number>(0);
  const [history, setHistory] = useState<TextHistoryState>(() =>
    TextEditingService.createHistory(activeDoc?.result?.editedText ?? '')
  );
  const [showFind, setShowFind] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [findFeedback, setFindFeedback] = useState<string | null>(null);

  // Tables controls
  const [activeTableIdx, setActiveTableIdx] = useState(0);
  const [showRedetect, setShowRedetect] = useState(false);
  const [redetectMode, setRedetectMode] = useState<'hybrid' | 'bordered' | 'borderless'>(
    config.tableDetectionMode
  );
  const [redetectSens, setRedetectSens] = useState(config.tableSensitivity);
  const [redetecting, setRedetecting] = useState(false);

  // Sync editor state when switching documents
  useEffect(() => {
    setHistory(
      TextEditingService.createHistory(activeDoc?.result?.editedText ?? '')
    );
    setSelectedWord(null);
    setActiveTableIdx(0);
    setFindFeedback(null);
  }, [activeDoc?.id]);

  if (!activeDoc || !activeDoc.result) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center px-6 py-24 text-center">
        <FileText className="h-10 w-10 text-slate-400 dark:text-slate-500" />
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          No extracted results yet
        </h2>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          {documents.length === 0
            ? 'Import one or more document images to begin OCR extraction.'
            : 'Run OCR on your queued images to inspect extracted text and tables.'}
        </p>
        <button
          type="button"
          onClick={documents.length === 0 ? onGoToUpload : onGoToProcessing}
          className="mt-6 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
        >
          {documents.length === 0 ? 'Go to Upload Workspace' : 'Go to Processing Queue'}
        </button>
      </div>
    );
  }

  const result = activeDoc.result;
  const tables = result.tables;
  const safeTableIdx = Math.min(activeTableIdx, Math.max(0, tables.length - 1));
  const currentTable = tables[safeTableIdx] ?? null;
  const textStats = TextEditingService.getStats(history.present);
  const matchCount = TextEditingService.countMatches(
    history.present,
    findQuery,
    caseSensitive
  );

  const commitText = (next: string) => {
    setHistory((h) => TextEditingService.push(h, next));
    onUpdateDocumentText(activeDoc.id, next);
  };

  const handleUndo = () => {
    const nextH = TextEditingService.undo(history);
    setHistory(nextH);
    onUpdateDocumentText(activeDoc.id, nextH.present);
  };

  const handleRedo = () => {
    const nextH = TextEditingService.redo(history);
    setHistory(nextH);
    onUpdateDocumentText(activeDoc.id, nextH.present);
  };

  const handleCopyText = async () => {
    await navigator.clipboard.writeText(history.present);
    setCopiedText(true);
    window.setTimeout(() => setCopiedText(false), 1800);
  };

  const handleSelectAll = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.select();
  };

  const handleFindNext = () => {
    if (!findQuery || !textareaRef.current) return;
    const hay = caseSensitive ? history.present : history.present.toLowerCase();
    const needle = caseSensitive ? findQuery : findQuery.toLowerCase();
    let idx = hay.indexOf(needle, findCursorRef.current);
    if (idx === -1 && findCursorRef.current > 0) {
      idx = hay.indexOf(needle, 0);
    }
    if (idx === -1) {
      setFindFeedback('No matching text found.');
      return;
    }
    findCursorRef.current = idx + needle.length;
    const el = textareaRef.current;
    el.focus();
    el.setSelectionRange(idx, idx + needle.length);
    setFindFeedback(`Highlighted match at character ${idx + 1}.`);
  };

  const handleReplaceFirst = () => {
    const res = TextEditingService.replaceFirst(
      history.present,
      findQuery,
      replaceQuery,
      caseSensitive
    );
    if (res.replaced) {
      commitText(res.text);
      setFindFeedback('Replaced 1 occurrence.');
    } else {
      setFindFeedback('No matching text found.');
    }
  };

  const handleReplaceAll = () => {
    const res = TextEditingService.replaceAll(
      history.present,
      findQuery,
      replaceQuery,
      caseSensitive
    );
    if (res.count > 0) {
      commitText(res.text);
      setFindFeedback(`Replaced ${res.count} occurrence${res.count > 1 ? 's' : ''}.`);
    } else {
      setFindFeedback('No matching text found.');
    }
  };

  const handleRedetectTables = async () => {
    setRedetecting(true);
    try {
      const processed = await ImagePreprocessingService.processImage(
        activeDoc.originalDataUrl,
        activeDoc.preprocessing,
        {
          autoDeskew: config.autoDeskew,
          autoEnhanceLowContrast: config.autoEnhanceLowContrast,
        }
      );
      const detected = TableDetectionService.detectTables(
        processed.canvas,
        result.words,
        {
          mode: redetectMode,
          sensitivity: redetectSens,
          minRows: config.minTableRows,
          minCols: config.minTableCols,
        }
      );
      processed.canvas.width = 0;
      processed.canvas.height = 0;
      onUpdateDocumentTables(
        activeDoc.id,
        detected.tables,
        detected.nonTableText
      );
      setActiveTableIdx(0);
      setShowRedetect(false);
    } finally {
      setRedetecting(false);
    }
  };

  const handleAddBlankTable = () => {
    const nextTable = TableDetectionService.createEmptyTable(
      3,
      3,
      `Table ${tables.length + 1}`
    );
    const updated = [...tables, nextTable];
    onUpdateDocumentTables(activeDoc.id, updated);
    setActiveTableIdx(updated.length - 1);
  };

  const confidenceColorText = (c: number) =>
    c >= 80
      ? 'text-emerald-700 dark:text-emerald-400'
      : c >= 60
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-red-700 dark:text-red-400';

  const hasGeometryTransform =
    activeDoc.preprocessing.rotation !== 0 ||
    Math.abs(activeDoc.preprocessing.fineAngle) >= 0.15 ||
    activeDoc.preprocessing.crop !== null;

  const imgSrc =
    useProcessedImg && activeDoc.processedDataUrl
      ? activeDoc.processedDataUrl
      : activeDoc.originalDataUrl;

  const overlaysAligned = useProcessedImg || !hasGeometryTransform;

  const renderImagePane = () => (
    <div className="flex h-full min-h-[420px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors ${
              showBoxes
                ? 'border-blue-600/30 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>Words</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTableBoxes((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors ${
              showTableBoxes
                ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <Table2 className="h-3 w-3" />
            <span>Tables</span>
          </button>
          {activeDoc.processedDataUrl && (
            <button
              type="button"
              onClick={() => setUseProcessedImg((v) => !v)}
              className="rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {useProcessedImg ? 'Preprocessed' : 'Original'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            aria-label="Zoom out"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 sm:min-h-0 sm:min-w-0 sm:p-1 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-h-[36px] w-11 text-center font-mono tabular-nums text-slate-600 hover:text-slate-900 sm:min-h-0 dark:text-slate-300 dark:hover:text-slate-100"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            aria-label="Zoom in"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 sm:min-h-0 sm:min-w-0 sm:p-1 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
        <div
          className="relative mx-auto origin-top-left"
          style={{
            width: `${zoom * 100}%`,
            maxWidth: zoom === 1 ? '100%' : 'none',
          }}
        >
          <img
            src={imgSrc}
            alt={activeDoc.name}
            className="block w-full rounded-sm bg-white shadow-sm"
          />
          <svg
            viewBox={`0 0 ${result.imageWidth} ${result.imageHeight}`}
            className="absolute inset-0 h-full w-full"
          >
            {overlaysAligned &&
              showTableBoxes &&
              tables.map((tbl) => (
                <g key={tbl.id}>
                  <rect
                    x={tbl.bbox.x0}
                    y={tbl.bbox.y0}
                    width={Math.max(0, tbl.bbox.x1 - tbl.bbox.x0)}
                    height={Math.max(0, tbl.bbox.y1 - tbl.bbox.y0)}
                    fill="rgba(16, 185, 129, 0.08)"
                    stroke="#10b981"
                    strokeWidth={Math.max(2, result.imageWidth / 420)}
                  />
                </g>
              ))}
            {overlaysAligned &&
              showBoxes &&
              result.words.map((w, idx) => {
                const isSelected = selectedWord === w;
                const stroke =
                  w.confidence >= 80
                    ? 'rgba(37, 99, 235, 0.45)'
                    : w.confidence >= 60
                    ? 'rgba(217, 119, 6, 0.7)'
                    : 'rgba(220, 38, 38, 0.8)';
                const fill = isSelected
                  ? 'rgba(37, 99, 235, 0.25)'
                  : 'rgba(37, 99, 235, 0.06)';
                return (
                  <rect
                    key={idx}
                    x={w.bbox.x0}
                    y={w.bbox.y0}
                    width={Math.max(1, w.bbox.x1 - w.bbox.x0)}
                    height={Math.max(1, w.bbox.y1 - w.bbox.y0)}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={Math.max(1, result.imageWidth / 1100)}
                    className="cursor-pointer transition-colors hover:fill-blue-500/20"
                    onClick={() => setSelectedWord(w)}
                  />
                );
              })}
          </svg>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        {!overlaysAligned ? (
          <span>Switch to Preprocessed view to align bounding-box highlights after crop or rotation</span>
        ) : selectedWord ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono font-medium text-slate-900 dark:text-slate-100">
              “{selectedWord.text}”
            </span>
            <span aria-hidden="true">·</span>
            <span className={`font-mono tabular-nums font-medium ${confidenceColorText(selectedWord.confidence)}`}>
              {selectedWord.confidence}% confidence
            </span>
          </div>
        ) : (
          <span>Click any highlighted region to inspect word text &amp; confidence</span>
        )}
        <span className="shrink-0 font-mono tabular-nums">
          {result.words.length} words
        </span>
      </div>
    </div>
  );

  const renderTextPane = () => (
    <div className="flex h-full min-h-[420px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={history.past.length === 0}
            onClick={handleUndo}
            title="Undo"
            aria-label="Undo text edit"
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={history.future.length === 0}
            onClick={handleRedo}
            title="Redo"
            aria-label="Redo text edit"
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleSelectAll}
            className="rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copiedText ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedText ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowFind((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              showFind
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span>Find &amp; Replace</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (result.nonTableText) {
              commitText(
                history.present === result.nonTableText
                  ? result.rawText
                  : result.nonTableText
              );
            }
          }}
          disabled={!result.nonTableText || tables.length === 0}
          className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          {history.present === result.nonTableText
            ? 'Show full raw OCR'
            : 'Hide table text'}
        </button>
      </div>

      {showFind && (
        <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Find text…"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setFindFeedback(null);
              }}
              className="min-w-[140px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              placeholder="Replace with…"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              className="min-w-[140px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-blue-600"
                />
                <span>Match case</span>
              </label>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {findQuery ? `${matchCount} match${matchCount !== 1 ? 'es' : ''}` : ''}
              </span>
              {findFeedback && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  {findFeedback}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!findQuery || matchCount === 0}
                onClick={handleFindNext}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Next
              </button>
              <button
                type="button"
                disabled={!findQuery || matchCount === 0}
                onClick={handleReplaceFirst}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Replace
              </button>
              <button
                type="button"
                disabled={!findQuery || matchCount === 0}
                onClick={handleReplaceAll}
                className="rounded-md bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                Replace all
              </button>
            </div>
          </div>
        </div>
      )}

      <textarea
        ref={textareaRef}
        value={history.present}
        onChange={(e) => commitText(e.target.value)}
        spellCheck={false}
        aria-label="Extracted OCR text editor"
        className="flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed text-slate-900 focus:outline-none dark:text-slate-100"
        placeholder="No text was extracted for this document."
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>
          {textStats.words} words · {textStats.lines} lines · {textStats.characters} chars
        </span>
        <span className={`font-medium ${confidenceColorText(result.confidence)}`}>
          {result.confidence}% avg confidence · {(result.processingTimeMs / 1000).toFixed(1)}s
        </span>
      </div>
    </div>
  );

  const renderTablesPane = () => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tables.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTableIdx(idx)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                safeTableIdx === idx
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.name} ({t.rows.length}×{t.columnCount})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRedetect((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Re-detect tables</span>
          </button>
          <button
            type="button"
            onClick={handleAddBlankTable}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New table</span>
          </button>
        </div>
      </div>

      {showRedetect && (
        <div className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            <label
              htmlFor="redetect-mode"
              className="block text-slate-600 dark:text-slate-400"
            >
              Detection method
            </label>
            <select
              id="redetect-mode"
              value={redetectMode}
              onChange={(e) =>
                setRedetectMode(e.target.value as 'hybrid' | 'bordered' | 'borderless')
              }
              className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="hybrid">Hybrid (bordered + borderless)</option>
              <option value="bordered">Bordered only</option>
              <option value="borderless">Borderless only</option>
            </select>
          </div>
          <div className="w-44">
            <div className="flex justify-between">
              <label htmlFor="redetect-sens" className="text-slate-600 dark:text-slate-400">
                Sensitivity
              </label>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {Math.round(redetectSens * 100)}%
              </span>
            </div>
            <input
              id="redetect-sens"
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={redetectSens}
              onChange={(e) => setRedetectSens(Number(e.target.value))}
              className="mt-2 w-full accent-blue-600"
            />
          </div>
          <button
            type="button"
            disabled={redetecting}
            onClick={handleRedetectTables}
            className="rounded-md bg-blue-600 px-3.5 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {redetecting ? 'Scanning…' : 'Run detection'}
          </button>
        </div>
      )}

      {currentTable ? (
        <TableEditor
          table={currentTable}
          docName={activeDoc.name}
          onChange={(updated) => {
            const next = tables.map((t, idx) =>
              idx === safeTableIdx ? updated : t
            );
            onUpdateDocumentTables(activeDoc.id, next);
          }}
          onDelete={() => {
            const next = tables.filter((_, idx) => idx !== safeTableIdx);
            onUpdateDocumentTables(activeDoc.id, next);
            setActiveTableIdx(0);
          }}
        />
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-900/50">
          <Table2 className="h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
            No tables detected automatically
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Try re-detecting with Borderless mode or higher sensitivity, or add a blank table manually to organize extracted values.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 py-4 sm:gap-5 sm:px-6 sm:py-6">
      {/* Document selector bar for batches */}
      {completedDocs.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCombinedMode(true)}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              combinedMode
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Combined Batch ({completedDocs.length})
          </button>
          {completedDocs.map((d, i) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setCombinedMode(false);
                onSelectDoc(d.id);
              }}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                !combinedMode && d.id === activeDoc.id
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {i + 1}. {d.name}
            </button>
          ))}
        </div>
      )}

      {combinedMode && completedDocs.length > 1 ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Combined Batch Results
              </h1>
              <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {completedDocs.length} documents ·{' '}
                {completedDocs.reduce((s, d) => s + (d.result?.words.length ?? 0), 0)} words ·{' '}
                {completedDocs.reduce((s, d) => s + (d.result?.tables.length ?? 0), 0)} tables
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const combined = completedDocs
                    .map((d) => `=== ${d.name} ===\n${d.result?.editedText ?? ''}`)
                    .join('\n\n');
                  await navigator.clipboard.writeText(combined);
                  setCopiedText(true);
                  window.setTimeout(() => setCopiedText(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {copiedText ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedText ? 'Copied all text' : 'Copy all text'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Download className="h-4 w-4" />
                <span>Export batch</span>
              </button>
            </div>
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Combined Extracted Text
            </h2>
            <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {completedDocs
                .map((d) => `=== ${d.name} ===\n${d.result?.editedText?.trim() || '(No text)'}`)
                .join('\n\n')}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              All Detected Tables
            </h2>
            {completedDocs.every((d) => (d.result?.tables.length ?? 0) === 0) ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No tables detected across the batch.
              </p>
            ) : (
              completedDocs.flatMap((doc) =>
                (doc.result?.tables ?? []).map((tbl, tIdx) => (
                  <TableEditor
                    key={tbl.id}
                    table={tbl}
                    docName={doc.name}
                    onChange={(updated) => {
                      const next = (doc.result?.tables ?? []).map((x, idx) =>
                        idx === tIdx ? updated : x
                      );
                      onUpdateDocumentTables(doc.id, next);
                    }}
                    onDelete={() => {
                      const next = (doc.result?.tables ?? []).filter((_, idx) => idx !== tIdx);
                      onUpdateDocumentTables(doc.id, next);
                    }}
                  />
                ))
              )
            )}
          </section>
        </div>
      ) : (
      <>
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {activeDoc.name}
          </h1>
          <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            <span className={confidenceColorText(result.confidence)}>
              {result.confidence}% confidence
            </span>
            {' · '}
            {result.language} · {result.words.length} words · {tables.length} table
            {tables.length !== 1 ? 's' : ''}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          {/* Segmented View Switcher (horizontally scrollable on narrow phones) */}
          <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'split', label: 'Split', Icon: Columns2 },
                { id: 'image', label: 'Image', Icon: ImageIcon },
                { id: 'text', label: 'Text', Icon: FileText },
                {
                  id: 'tables',
                  label: `Tables (${tables.length})`,
                  Icon: Table2,
                },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubView(id)}
                className={`inline-flex min-h-[38px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:flex-none whitespace-nowrap ${
                  subView === id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 sm:min-h-0 sm:w-auto whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Warnings */}
      {result.warnings.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
          {result.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Active View Body */}
      {subView === 'image' && <div className="min-h-[60vh] lg:h-[72vh]">{renderImagePane()}</div>}
      {subView === 'text' && <div className="min-h-[60vh] lg:h-[72vh]">{renderTextPane()}</div>}
      {subView === 'tables' && <div>{renderTablesPane()}</div>}
      {subView === 'split' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="min-h-[340px] lg:h-[72vh]">{renderImagePane()}</div>
          <div className="flex min-h-[380px] flex-col gap-3 lg:h-[72vh]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setSplitRightMode('text')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    splitRightMode === 'text'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Text Editor
                </button>
                <button
                  type="button"
                  onClick={() => setSplitRightMode('tables')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    splitRightMode === 'tables'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Tables ({tables.length})
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {splitRightMode === 'text' ? renderTextPane() : renderTablesPane()}
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
