import {
  Check,
  Columns3,
  Copy,
  Download,
  Eye,
  Merge,
  Pencil,
  Plus,
  Rows3,
  Split,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { ExtractedTable } from '../types/ocr';
import { CSVExportService } from '../services/CSVExportService';
import { SpreadsheetExportService } from '../services/SpreadsheetExportService';
import { TableDetectionService } from '../services/TableDetectionService';

interface TableEditorProps {
  table: ExtractedTable;
  docName: string;
  onChange: (updated: ExtractedTable) => void;
  onDelete: () => void;
}

export function TableEditor({ table, docName, onChange, onDelete }: TableEditorProps) {
  const [previewMode, setPreviewMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null);
  const [focusEnd, setFocusEnd] = useState<{ r: number; c: number } | null>(null);

  const selectionRange =
    anchor && focusEnd
      ? {
          minR: Math.min(anchor.r, focusEnd.r),
          maxR: Math.max(anchor.r, focusEnd.r),
          minC: Math.min(anchor.c, focusEnd.c),
          maxC: Math.max(anchor.c, focusEnd.c),
        }
      : anchor
      ? { minR: anchor.r, maxR: anchor.r, minC: anchor.c, maxC: anchor.c }
      : null;

  const canMerge =
    selectionRange !== null &&
    (selectionRange.maxR > selectionRange.minR ||
      selectionRange.maxC > selectionRange.minC);

  const activeCell = anchor ? table.rows[anchor.r]?.[anchor.c] : null;
  const canSplit =
    activeCell !== null &&
    activeCell !== undefined &&
    (activeCell.rowSpan > 1 || activeCell.colSpan > 1);

  const handleCopy = async () => {
    await CSVExportService.copyTableToClipboard(table, 'tsv');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Table Meta & Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <input
            type="text"
            value={table.name}
            onChange={(e) => onChange({ ...table, name: e.target.value })}
            aria-label="Table name"
            className="w-40 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-slate-900 hover:border-slate-300 focus:border-blue-600 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-950"
          />
          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {table.rows.length}×{table.columnCount} · {table.detectionMethod} ·{' '}
            {table.confidence}% conf
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {previewMode ? (
              <>
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                <span>Preview</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={() => CSVExportService.exportSingleTable(table, docName)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              SpreadsheetExportService.exportSingleTableToXLSX(table, docName)
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>XLSX</span>
          </button>

          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${table.name}`}
            className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Structural Editing Controls */}
      {!previewMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onChange(TableDetectionService.addRow(table, anchor?.r))
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Rows3 className="h-3.5 w-3.5" />
              <span>Add row</span>
            </button>
            <button
              type="button"
              disabled={table.rows.length <= 1}
              onClick={() =>
                onChange(
                  TableDetectionService.removeRow(
                    table,
                    anchor?.r ?? table.rows.length - 1
                  )
                )
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Remove row</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(TableDetectionService.addColumn(table, anchor?.c))
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Columns3 className="h-3.5 w-3.5" />
              <Plus className="h-3 w-3 -ml-0.5" />
              <span>Add col</span>
            </button>
            <button
              type="button"
              disabled={table.columnCount <= 1}
              onClick={() =>
                onChange(
                  TableDetectionService.removeColumn(
                    table,
                    anchor?.c ?? table.columnCount - 1
                  )
                )
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Remove col</span>
            </button>

            <button
              type="button"
              disabled={!canMerge}
              onClick={() => {
                if (!selectionRange) return;
                onChange(
                  TableDetectionService.mergeCells(
                    table,
                    selectionRange.minR,
                    selectionRange.minC,
                    selectionRange.maxR,
                    selectionRange.maxC
                  )
                );
                setFocusEnd(null);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Merge className="h-3.5 w-3.5" />
              <span>Merge</span>
            </button>

            <button
              type="button"
              disabled={!canSplit}
              onClick={() => {
                if (!anchor) return;
                onChange(TableDetectionService.splitCell(table, anchor.r, anchor.c));
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Split className="h-3.5 w-3.5" />
              <span>Split</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={table.hasHeaderRow}
              onChange={(e) =>
                onChange({ ...table, hasHeaderRow: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-blue-600"
            />
            <span>First row is header</span>
          </label>
        </div>
      )}

      {/* Spreadsheet Grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full border-collapse text-left text-xs">
          <tbody>
            {table.rows.map((row, rIdx) => {
              const isHeaderRow = table.hasHeaderRow && rIdx === 0;
              return (
                <tr
                  key={rIdx}
                  className={
                    isHeaderRow
                      ? 'bg-slate-100 font-semibold dark:bg-slate-800/80'
                      : 'even:bg-slate-50/60 dark:even:bg-slate-950/30'
                  }
                >
                  {!previewMode && (
                    <th className="w-9 border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-center font-mono text-[11px] font-normal tabular-nums text-slate-400 select-none dark:border-slate-800 dark:bg-slate-950">
                      {rIdx + 1}
                    </th>
                  )}
                  {row.map((cell, cIdx) => {
                    if (cell.hidden) return null;
                    const inSelection =
                      selectionRange !== null &&
                      rIdx >= selectionRange.minR &&
                      rIdx <= selectionRange.maxR &&
                      cIdx >= selectionRange.minC &&
                      cIdx <= selectionRange.maxC;
                    const lowConf = cell.text.trim().length > 0 && cell.confidence < 65;

                    return (
                      <td
                        key={cell.id}
                        rowSpan={cell.rowSpan}
                        colSpan={cell.colSpan}
                        onClick={(e) => {
                          if (e.shiftKey && anchor) {
                            setFocusEnd({ r: rIdx, c: cIdx });
                          } else {
                            setAnchor({ r: rIdx, c: cIdx });
                            setFocusEnd(null);
                          }
                        }}
                        className={`min-w-[128px] border-b border-r border-slate-200 p-0 align-top sm:min-w-[110px] dark:border-slate-800 ${
                          inSelection
                            ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-500 dark:bg-blue-950/40'
                            : lowConf
                            ? 'bg-amber-50/60 dark:bg-amber-950/20'
                            : ''
                        }`}
                      >
                        {previewMode ? (
                          <div
                            className={`px-3 py-2.5 text-slate-900 dark:text-slate-100 ${
                              isHeaderRow ? 'font-semibold' : 'font-mono tabular-nums'
                            }`}
                          >
                            {cell.text || <span className="text-slate-300 dark:text-slate-600">—</span>}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={cell.text}
                            title={
                              lowConf
                                ? `Low OCR confidence (${cell.confidence}%) — verify text`
                                : `OCR confidence: ${cell.confidence}%`
                            }
                            onFocus={() => {
                              setAnchor({ r: rIdx, c: cIdx });
                            }}
                            onChange={(e) =>
                              onChange(
                                TableDetectionService.updateCellText(
                                  table,
                                  rIdx,
                                  cIdx,
                                  e.target.value
                                )
                              )
                            }
                            className={`min-h-[40px] w-full bg-transparent px-3 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none sm:min-h-0 sm:px-2.5 sm:py-2 dark:text-slate-100 dark:focus:bg-slate-950 ${
                              isHeaderRow ? 'font-semibold' : 'font-mono tabular-nums'
                            }`}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!previewMode && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Tip: Hold Shift and click another cell to select a range for merging. Cells highlighted in amber indicate confidence below 65%.
        </p>
      )}
    </div>
  );
}
