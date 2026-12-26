import { FIELD_LABELS, ImportJob, ImportRow, PRODUCT_FIELDS } from '../../types/import';
import { SalePilotImportService } from '../salepilot/SalePilotImportService';

const RESULT: Record<ImportRow['status'], string> = {
  created: 'Added', updated: 'Updated', skipped: 'Skipped', failed: 'Failed', pending: 'Not sent', sending: 'Not confirmed',
};

/** A cell starting with = + - @ would run as a formula when opened in Excel. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export class ImportReportService {
  static toCsv(job: ImportJob): string {
    const s = SalePilotImportService.summary(job.rows);
    const lines: (string | number)[][] = [
      ['Import', job.name],
      ['Shop', job.storeName ?? ''],
      ['Date', new Date(job.finishedAt ?? job.startedAt ?? job.updatedAt).toLocaleString()],
      ['Products detected', s.detected],
      ['Approved for import', s.approved],
      ['Added', s.created],
      ['Updated', s.updated],
      ['Skipped', s.skipped],
      ['Failed', s.failed],
      ['Not sent', s.waiting],
      [],
      ['Result', 'Reason', 'Details changed', 'Found on', ...PRODUCT_FIELDS.map((f) => FIELD_LABELS[f])],
      ...job.rows.map((r) => [
        r.selected ? RESULT[r.status] : 'Left out',
        r.selected ? r.error ?? '' : r.note ?? '',
        r.status === 'updated' ? (r.decision?.fields ?? []).map((f) => FIELD_LABELS[f]).join('; ') : '',
        r.sources.join('; '),
        ...PRODUCT_FIELDS.map((f) => r.values[f]),
      ]),
    ];
    return '\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n');
  }

  static download(job: ImportJob): void {
    const url = URL.createObjectURL(new Blob([this.toCsv(job)], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `import-report-${new Date(job.startedAt ?? job.updatedAt).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
