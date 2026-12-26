import { DocumentItem, ExtractedTable } from '../types/ocr';

function escapeCsvCell(value: string): string {
  const needsQuotes = /[",\n\r]/.test(value);
  const safe = value.replace(/"/g, '""');
  return needsQuotes ? `"${safe}"` : safe;
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitize(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'table';
}

export class CSVExportService {
  static serializeTable(table: ExtractedTable, delimiter = ','): string {
    return table.rows
      .map((row) =>
        row
          .map((cell) => {
            const val = cell.hidden ? '' : cell.text;
            if (delimiter === '\t') return val.replace(/[\t\r\n]+/g, ' ');
            return escapeCsvCell(val);
          })
          .join(delimiter)
      )
      .join('\r\n');
  }

  static exportSingleTable(table: ExtractedTable, docName?: string): void {
    const csv = '\uFEFF' + this.serializeTable(table); // BOM for clean Excel UTF-8 opening
    const base = docName ? `${sanitize(docName)}-${sanitize(table.name)}` : sanitize(table.name);
    triggerDownload(csv, `${base}.csv`, 'text/csv;charset=utf-8;');
  }

  static exportCombinedTables(
    documents: DocumentItem[],
    selectedTableIds: string[],
    baseName = 'optitable-tables'
  ): void {
    const sections: string[] = [];

    for (const doc of documents) {
      if (!doc.result) continue;
      for (const table of doc.result.tables) {
        if (!selectedTableIds.includes(table.id)) continue;
        sections.push(`"${doc.name.replace(/"/g, '""')} — ${table.name.replace(/"/g, '""')}"`);
        sections.push(this.serializeTable(table));
        sections.push('');
      }
    }

    if (sections.length === 0) {
      throw new Error('No tables selected for CSV export.');
    }

    triggerDownload(
      '\uFEFF' + sections.join('\r\n'),
      `${sanitize(baseName)}.csv`,
      'text/csv;charset=utf-8;'
    );
  }

  static async copyTableToClipboard(
    table: ExtractedTable,
    format: 'tsv' | 'csv' = 'tsv'
  ): Promise<void> {
    const data = this.serializeTable(table, format === 'tsv' ? '\t' : ',');
    await navigator.clipboard.writeText(data);
  }
}
