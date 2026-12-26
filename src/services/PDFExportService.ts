import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DocumentItem, PDFExportOptions } from '../types/ocr';
import { loadImageElement } from './ImageImportService';

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'optitable-export';
}

function getDocAutoTableLastY(pdf: jsPDF, fallback: number): number {
  const rec = pdf as unknown as { lastAutoTable?: { finalY?: number } };
  return typeof rec.lastAutoTable?.finalY === 'number'
    ? rec.lastAutoTable.finalY
    : fallback;
}

export class PDFExportService {
  static async exportToPDF(
    documents: DocumentItem[],
    options: PDFExportOptions
  ): Promise<void> {
    const selectedDocs = documents.filter(
      (d) => options.documentIds.includes(d.id) && d.result
    );
    if (selectedDocs.length === 0) {
      throw new Error('Select at least one processed document to export.');
    }

    const pdf = new jsPDF({
      orientation: options.orientation,
      unit: 'mm',
      format: options.pageSize,
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = Math.max(8, Math.min(35, options.marginMm));
    const usableW = pageW - margin * 2;
    const usableH = pageH - margin * 2;

    // Cover / header block on first page
    let y = margin;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.setTextColor(15, 23, 42);
    pdf.text(options.title || 'OptiTable OCR Export', margin, y + 6);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Generated ${new Date().toLocaleString()} · ${selectedDocs.length} document${selectedDocs.length > 1 ? 's' : ''} · Processed locally in browser`,
      margin,
      y + 12
    );
    y += 18;
    pdf.setDrawColor(203, 213, 225);
    pdf.line(margin, y, pageW - margin, y);
    y += 8;

    for (let dIdx = 0; dIdx < selectedDocs.length; dIdx++) {
      const doc = selectedDocs[dIdx];
      const result = doc.result!;

      if (dIdx > 0) {
        pdf.addPage();
        y = margin;
      }

      // Document title
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.setTextColor(15, 23, 42);
      pdf.text(doc.name, margin, y + 4);
      y += 7;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `Confidence: ${result.confidence}% · Language: ${result.language} · Dimensions: ${result.imageWidth}×${result.imageHeight}px · Tables: ${result.tables.length}`,
        margin,
        y + 3
      );
      y += 8;

      // Optional embedded original image
      if (options.includeImages) {
        try {
          const img = await loadImageElement(doc.processedDataUrl || doc.originalDataUrl);
          const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
          const maxImgH = usableH * 0.55;
          let drawW = usableW;
          let drawH = drawW * ratio;
          if (drawH > maxImgH) {
            drawH = maxImgH;
            drawW = drawH / ratio;
          }
          if (y + drawH > pageH - margin) {
            pdf.addPage();
            y = margin;
          }
          const imgFormat = doc.mimeType === 'image/jpeg' && !doc.processedDataUrl ? 'JPEG' : 'PNG';
          pdf.addImage(
            doc.processedDataUrl || doc.originalDataUrl,
            imgFormat,
            margin,
            y,
            drawW,
            drawH
          );
          y += drawH + 8;
        } catch {
          // Skip broken image cleanly
        }
      }

      // Optional extracted text (selectable/searchable)
      if (options.includeText && result.editedText.trim()) {
        if (y + 18 > pageH - margin) {
          pdf.addPage();
          y = margin;
        }
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(30, 41, 59);
        pdf.text('Extracted Text', margin, y + 4);
        y += 8;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        pdf.setTextColor(30, 41, 59);
        const lines = pdf.splitTextToSize(result.editedText.trim(), usableW) as string[];
        const lineHeight = 4.6;

        for (const line of lines) {
          if (y + lineHeight > pageH - margin) {
            pdf.addPage();
            y = margin;
          }
          pdf.text(line, margin, y);
          y += lineHeight;
        }
        y += 6;
      }

      // Optional extracted tables
      if (options.includeTables && result.tables.length > 0) {
        const chosenTables = result.tables.filter((t) =>
          options.selectedTableIds.includes(t.id)
        );
        for (const table of chosenTables) {
          if (y + 24 > pageH - margin) {
            pdf.addPage();
            y = margin;
          }
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(10);
          pdf.setTextColor(30, 41, 59);
          pdf.text(`${table.name} (${table.detectionMethod})`, margin, y + 4);
          y += 7;

          const head =
            table.hasHeaderRow && table.rows.length > 0
              ? [
                  table.rows[0]
                    .filter((c) => !c.hidden)
                    .map((c) => ({
                      content: c.text,
                      colSpan: c.colSpan > 1 ? c.colSpan : undefined,
                      rowSpan: c.rowSpan > 1 ? c.rowSpan : undefined,
                    })),
                ]
              : undefined;

          const bodyStart = table.hasHeaderRow ? 1 : 0;
          const body = table.rows.slice(bodyStart).map((row) =>
            row
              .filter((c) => !c.hidden)
              .map((c) => ({
                content: c.text,
                colSpan: c.colSpan > 1 ? c.colSpan : undefined,
                rowSpan: c.rowSpan > 1 ? c.rowSpan : undefined,
              }))
          );

          autoTable(pdf, {
            startY: y,
            margin: { left: margin, right: margin },
            head,
            body,
            theme: 'grid',
            styles: {
              fontSize: 8.5,
              cellPadding: 2.5,
              textColor: [15, 23, 42],
              lineColor: [203, 213, 225],
              lineWidth: 0.2,
              overflow: 'linebreak',
            },
            headStyles: {
              fillColor: [15, 23, 42],
              textColor: [248, 250, 252],
              fontStyle: 'bold',
            },
            alternateRowStyles: {
              fillColor: [248, 250, 252],
            },
          });

          y = getDocAutoTableLastY(pdf, y + 14) + 10;
        }
      }
    }

    // Add quiet page numbers
    const totalPages = pdf.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      pdf.setPage(p);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(148, 163, 184);
      pdf.text(
        `Page ${p} of ${totalPages}`,
        pageW - margin,
        pageH - Math.max(4, margin / 2),
        { align: 'right' }
      );
    }

    pdf.save(`${sanitizeFileName(options.title || 'optitable-export')}.pdf`);
  }
}
