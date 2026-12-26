import { DocumentItem, OCRLine } from '../../types/ocr';
import { SourceTable } from '../../types/import';
import { generateId } from '../ImageImportService';

const SPREADSHEET = /\.(xlsx|xls|csv|tsv|ods)$/i;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 5000;

/**
 * A page where no table was found is usually a plain list: "Sugar 2kg  24  38.50".
 * Read each line as a name followed by its trailing numbers, or by wide gaps.
 */
function tableFromLines(lines: OCRLine[]): { rows: string[][]; confidence: number[][] } {
  const rows = lines
    .map((line) => {
      const text = line.text.trim();
      const parts = text.split(/\s{2,}|\s*\|\s*/).filter(Boolean);
      if (parts.length > 1) return parts;
      const tail = /^(.*?[^\d\s].*?)((?:\s+(?:[Kk]\s?)?\d[\d.,]*){1,5})$/.exec(text);
      return tail ? [tail[1], ...tail[2].trim().split(/\s+(?=[Kk]?\s?\d)/)] : [text];
    })
    .map((parts, i) => ({ parts, conf: lines[i].confidence }))
    .filter((r) => /[\p{L}\p{N}]/u.test(r.parts.join('')));
  const width = Math.max(0, ...rows.map((r) => r.parts.length));
  return {
    rows: rows.map((r) => Array.from({ length: width }, (_, c) => r.parts[c] ?? '')),
    confidence: rows.map((r) => Array.from({ length: width }, () => r.conf)),
  };
}

export class SourceTableService {
  static isSpreadsheet(file: File): boolean {
    return SPREADSHEET.test(file.name);
  }

  static fromDocuments(documents: DocumentItem[]): SourceTable[] {
    const out: SourceTable[] = [];
    documents.forEach((doc, i) => {
      if (doc.status !== 'completed' || !doc.result) return;
      const source = `Page ${i + 1}`;
      for (const t of doc.result.tables) {
        out.push({
          id: t.id,
          source,
          rows: t.rows.map((r) => r.map((c) => (c.hidden ? '' : c.text))),
          confidence: t.rows.map((r) => r.map((c) => c.confidence)),
        });
      }
      if (doc.result.tables.length === 0 && doc.result.lines.length > 0) {
        const list = tableFromLines(doc.result.lines);
        if (list.rows.length > 0) out.push({ id: `list-${doc.id}`, source, ...list });
      }
    });
    return out;
  }

  static async fromSpreadsheet(file: File): Promise<SourceTable[]> {
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 10 MB. Split it and add the parts.`);
    const mod = await import('xlsx');
    // Bundlers name every part; Node keeps some of them on the default export.
    const XLSX = mod.SSF ? mod : (mod as unknown as { default: typeof mod }).default;
    const isText = /\.(csv|tsv)$/i.test(file.name);
    const book = isText
      ? // raw: keep "007" and long barcodes as they are written
        XLSX.read(await file.text(), { type: 'string', raw: true, sheetRows: MAX_ROWS + 1 })
      : XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true, cellFormula: false, cellHTML: false, sheetRows: MAX_ROWS + 1 });

    const out: SourceTable[] = [];
    for (const name of book.SheetNames) {
      const sheet = book.Sheets[name];
      if (!sheet['!ref']) continue;
      const range = XLSX.utils.decode_range(sheet['!ref']);
      const rows: string[][] = [];
      for (let r = range.s.r; r <= range.e.r; r++) {
        const row: string[] = [];
        for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 59); c++) {
          const cell = sheet[XLSX.utils.encode_cell({ r, c })];
          let text = '';
          if (cell && cell.t !== 'e' && cell.v !== undefined) {
            if (cell.t === 'n' && !isText && XLSX.SSF.is_date(String(cell.z ?? ''))) {
              const d = XLSX.SSF.parse_date_code(cell.v as number);
              text = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
            } else if (cell.t === 'n') {
              // The number itself, not "6.0E+12" or a rounded price; but keep
              // zeros a format puts in front of a code.
              const shown = String(cell.w ?? '').trim();
              text = /^0\d+$/.test(shown) ? shown : String(Number((cell.v as number).toFixed(6)));
            } else {
              text = String(cell.v).trim();
            }
          }
          row.push(text);
        }
        rows.push(row);
      }
      const filled = rows.filter((r) => r.some(Boolean));
      if (filled.length === 0) continue;
      if (filled.length > MAX_ROWS) throw new Error(`${file.name} has more than ${MAX_ROWS} rows. Split it and add the parts.`);
      const used = filled[0].map((_, c) => filled.some((r) => r[c]));
      out.push({
        id: generateId('sheet'),
        source: book.SheetNames.length > 1 ? `${file.name} (${name})` : file.name,
        rows: filled.map((r) => r.filter((_, c) => used[c])),
      });
    }
    if (out.length === 0) throw new Error(`${file.name} is empty.`);
    return out;
  }
}
