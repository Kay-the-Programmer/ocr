import {
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { DocumentItem, GeneralExportSelection } from '../types/ocr';

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return {
    bytes,
    type: match[1].toLowerCase() === 'png' ? 'png' : 'jpg',
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFile(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'optitable-export';
}

export class DocumentExportService {
  static exportToTXT(
    documents: DocumentItem[],
    selection: GeneralExportSelection,
    title = 'optitable-text'
  ): void {
    const selected = documents.filter(
      (d) => selection.documentIds.includes(d.id) && d.result
    );
    if (selected.length === 0) {
      throw new Error('Select at least one processed document to export.');
    }

    const parts: string[] = [];
    for (const doc of selected) {
      const res = doc.result!;
      parts.push(`=== ${doc.name} ===`);
      if (selection.includeMetadata) {
        parts.push(
          `Confidence: ${res.confidence}% | Language: ${res.language} | Tables: ${res.tables.length}`
        );
      }
      parts.push('');
      if (selection.includeText && res.editedText.trim()) {
        parts.push(res.editedText.trim());
        parts.push('');
      }
      if (selection.includeTables) {
        for (const table of res.tables) {
          if (!selection.selectedTableIds.includes(table.id)) continue;
          parts.push(`--- ${table.name} (${table.detectionMethod}) ---`);
          for (const row of table.rows) {
            parts.push(row.map((c) => (c.hidden ? '' : c.text)).join('\t'));
          }
          parts.push('');
        }
      }
    }

    triggerBlobDownload(
      new Blob([parts.join('\r\n')], { type: 'text/plain;charset=utf-8' }),
      `${sanitizeFile(title)}.txt`
    );
  }

  static exportToJSON(
    documents: DocumentItem[],
    selection: GeneralExportSelection,
    title = 'optitable-structured'
  ): void {
    const selected = documents.filter(
      (d) => selection.documentIds.includes(d.id) && d.result
    );
    if (selected.length === 0) {
      throw new Error('Select at least one processed document to export.');
    }

    const payload = {
      application: 'OptiTable',
      exportedAt: new Date().toISOString(),
      documentCount: selected.length,
      documents: selected.map((doc) => {
        const res = doc.result!;
        return {
          id: doc.id,
          name: doc.name,
          dimensions: { width: res.imageWidth, height: res.imageHeight },
          ...(selection.includeMetadata
            ? {
                mimeType: doc.mimeType,
                sizeBytes: doc.size,
                language: res.language,
                confidence: res.confidence,
                processingTimeMs: res.processingTimeMs,
              }
            : {}),
          ...(selection.includeText
            ? {
                text: res.editedText,
                paragraphs: res.paragraphs,
                nonTableText: res.nonTableText,
              }
            : {}),
          ...(selection.includeTables
            ? {
                tables: res.tables
                  .filter((t) => selection.selectedTableIds.includes(t.id))
                  .map((t) => ({
                    id: t.id,
                    name: t.name,
                    detectionMethod: t.detectionMethod,
                    confidence: t.confidence,
                    hasHeaderRow: t.hasHeaderRow,
                    bbox: t.bbox,
                    rows: t.rows.map((r) =>
                      r.map((c) => ({
                        text: c.text,
                        confidence: c.confidence,
                        rowSpan: c.rowSpan,
                        colSpan: c.colSpan,
                        hidden: Boolean(c.hidden),
                      }))
                    ),
                  })),
              }
            : {}),
        };
      }),
    };

    triggerBlobDownload(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `${sanitizeFile(title)}.json`
    );
  }

  static async exportToDOCX(
    documents: DocumentItem[],
    selection: GeneralExportSelection,
    title = 'OptiTable Document Export'
  ): Promise<void> {
    const selected = documents.filter(
      (d) => selection.documentIds.includes(d.id) && d.result
    );
    if (selected.length === 0) {
      throw new Error('Select at least one processed document to export.');
    }

    const children: (Paragraph | Table)[] = [
      new Paragraph({
        text: title,
        heading: HeadingLevel.TITLE,
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: `Generated ${new Date().toLocaleString()} · Processed locally in browser`,
            color: '64748B',
            size: 18,
          }),
        ],
        spacing: { after: 300 },
      }),
    ];

    for (const doc of selected) {
      const res = doc.result!;
      children.push(
        new Paragraph({
          text: doc.name,
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        })
      );

      if (selection.includeMetadata) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Confidence: ${res.confidence}% · Language: ${res.language} · Dimensions: ${res.imageWidth}×${res.imageHeight}px`,
                color: '64748B',
                size: 18,
              }),
            ],
            spacing: { after: 180 },
          })
        );
      }

      if (selection.includeImages) {
        const parsed = dataUrlToBytes(doc.processedDataUrl || doc.originalDataUrl);
        if (parsed) {
          const maxW = 540;
          const aspect = res.imageHeight / Math.max(1, res.imageWidth);
          const drawW = maxW;
          const drawH = Math.min(680, Math.round(drawW * aspect));
          children.push(
            new Paragraph({
              children: [
                new ImageRun({
                  data: parsed.bytes,
                  type: parsed.type,
                  transformation: { width: drawW, height: drawH },
                }),
              ],
              spacing: { after: 200 },
            })
          );
        }
      }

      if (selection.includeText && res.editedText.trim()) {
        children.push(
          new Paragraph({
            text: 'Extracted Text',
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 100 },
          })
        );

        const lines = res.editedText.split('\n');
        for (const line of lines) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line, size: 21 })],
              spacing: { after: 60 },
            })
          );
        }
      }

      if (selection.includeTables) {
        const chosen = res.tables.filter((t) =>
          selection.selectedTableIds.includes(t.id)
        );
        for (const tbl of chosen) {
          children.push(
            new Paragraph({
              text: `${tbl.name} (${tbl.detectionMethod})`,
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 200, after: 100 },
            })
          );

          const docxRows = tbl.rows.map(
            (row, rIdx) =>
              new TableRow({
                children: row
                  .filter((c) => !c.hidden)
                  .map(
                    (cell) =>
                      new TableCell({
                        columnSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
                        rowSpan: cell.rowSpan > 1 ? cell.rowSpan : undefined,
                        shading:
                          tbl.hasHeaderRow && rIdx === 0
                            ? { fill: 'E2E8F0' }
                            : undefined,
                        borders: {
                          top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                          left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                          right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                        },
                        children: [
                          new Paragraph({
                            children: [
                              new TextRun({
                                text: cell.text,
                                bold: Boolean(tbl.hasHeaderRow && rIdx === 0),
                                size: 20,
                              }),
                            ],
                          }),
                        ],
                      })
                  ),
              })
          );

          children.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: docxRows,
            })
          );
        }
      }
    }

    const docx = new Document({
      sections: [{ children }],
    });

    const blob = await Packer.toBlob(docx);
    triggerBlobDownload(blob, `${sanitizeFile(title)}.docx`);
  }
}
