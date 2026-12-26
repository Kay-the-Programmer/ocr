import * as XLSX from 'xlsx';
import { DocumentItem, ExtractedTable } from '../types/ocr';

function sanitizeSheetName(name: string, existing: Set<string>): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Sheet';
  let candidate = cleaned;
  let counter = 2;
  while (existing.has(candidate)) {
    const suffix = ` (${counter})`;
    candidate = cleaned.slice(0, 31 - suffix.length) + suffix;
    counter++;
  }
  existing.add(candidate);
  return candidate;
}

function sanitizeFile(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'optitable-workbook';
}

export class SpreadsheetExportService {
  static exportTablesToXLSX(
    documents: DocumentItem[],
    selectedTableIds: string[],
    includeTextSheet = true,
    filename = 'optitable-export'
  ): void {
    const workbook = XLSX.utils.book_new();
    const usedNames = new Set<string>();
    const summaryRows: (string | number)[][] = [
      ['Document', 'Table', 'Method', 'Rows', 'Columns', 'Confidence (%)'],
    ];

    let exportedCount = 0;

    for (const doc of documents) {
      if (!doc.result) continue;
      for (const table of doc.result.tables) {
        if (!selectedTableIds.includes(table.id)) continue;
        const sheetName = sanitizeSheetName(`${doc.name.split('.')[0]} ${table.name}`, usedNames);
        const aoa = table.rows.map((row) => row.map((c) => (c.hidden ? '' : c.text)));
        const ws = XLSX.utils.aoa_to_sheet(aoa);

        // Build merges for merged cells
        const merges: XLSX.Range[] = [];
        table.rows.forEach((row, r) => {
          row.forEach((cell, c) => {
            if (!cell.hidden && (cell.rowSpan > 1 || cell.colSpan > 1)) {
              merges.push({
                s: { r, c },
                e: { r: r + cell.rowSpan - 1, c: c + cell.colSpan - 1 },
              });
            }
          });
        });
        if (merges.length > 0) {
          ws['!merges'] = merges;
        }

        // Auto-size columns reasonably
        ws['!cols'] = Array.from({ length: table.columnCount }, (_, cIdx) => {
          const maxLen = aoa.reduce(
            (max, row) => Math.max(max, (row[cIdx] ?? '').length),
            10
          );
          return { wch: Math.min(48, maxLen + 4) };
        });

        XLSX.utils.book_append_sheet(workbook, ws, sheetName);
        summaryRows.push([
          doc.name,
          table.name,
          table.detectionMethod,
          table.rows.length,
          table.columnCount,
          table.confidence,
        ]);
        exportedCount++;
      }
    }

    if (includeTextSheet) {
      const textRows: (string | number)[][] = [['Document', 'Confidence (%)', 'Extracted Text']];
      for (const doc of documents) {
        if (!doc.result) continue;
        textRows.push([doc.name, doc.result.confidence, doc.result.editedText]);
      }
      if (textRows.length > 1) {
        const wsText = XLSX.utils.aoa_to_sheet(textRows);
        wsText['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 80 }];
        XLSX.utils.book_append_sheet(
          workbook,
          wsText,
          sanitizeSheetName('Extracted Text', usedNames)
        );
      }
    }

    if (exportedCount > 0) {
      const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
      wsSummary['!cols'] = [
        { wch: 28 },
        { wch: 14 },
        { wch: 14 },
        { wch: 8 },
        { wch: 10 },
        { wch: 15 },
      ];
      XLSX.utils.book_append_sheet(
        workbook,
        wsSummary,
        sanitizeSheetName('Summary', usedNames)
      );
    }

    if (workbook.SheetNames.length === 0) {
      throw new Error('Nothing selected to export to XLSX.');
    }

    XLSX.writeFile(workbook, `${sanitizeFile(filename)}.xlsx`);
  }

  static exportSingleTableToXLSX(table: ExtractedTable, docName?: string): void {
    const wb = XLSX.utils.book_new();
    const aoa = table.rows.map((row) => row.map((c) => (c.hidden ? '' : c.text)));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const merges: XLSX.Range[] = [];
    table.rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (!cell.hidden && (cell.rowSpan > 1 || cell.colSpan > 1)) {
          merges.push({
            s: { r, c },
            e: { r: r + cell.rowSpan - 1, c: c + cell.colSpan - 1 },
          });
        }
      });
    });
    if (merges.length > 0) ws['!merges'] = merges;
    ws['!cols'] = Array.from({ length: table.columnCount }, (_, cIdx) => {
      const maxLen = aoa.reduce((m, row) => Math.max(m, (row[cIdx] ?? '').length), 10);
      return { wch: Math.min(48, maxLen + 4) };
    });
    XLSX.utils.book_append_sheet(wb, ws, table.name.slice(0, 31));
    XLSX.writeFile(
      wb,
      `${sanitizeFile(docName ? `${docName}-${table.name}` : table.name)}.xlsx`
    );
  }
}
