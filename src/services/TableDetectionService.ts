import {
  BoundingBox,
  ExtractedTable,
  OCRWord,
  TableCell,
} from '../types/ocr';
import { generateId } from './ImageImportService';

interface LineSegment {
  pos: number; // y for horizontal, x for vertical
  start: number;
  end: number;
}

export interface TableDetectionConfig {
  mode: 'hybrid' | 'bordered' | 'borderless';
  sensitivity: number; // 0.3..1.0
  minRows: number;
  minCols: number;
}

function makeCell(
  text = '',
  confidence = 100,
  isHeader = false,
  bbox?: BoundingBox
): TableCell {
  return {
    id: generateId('cell'),
    text,
    confidence,
    rowSpan: 1,
    colSpan: 1,
    isHeader,
    bbox,
  };
}

function isBoxInside(inner: BoundingBox, outer: BoundingBox, pad = 6): boolean {
  const cx = (inner.x0 + inner.x1) / 2;
  const cy = (inner.y0 + inner.y1) / 2;
  return (
    cx >= outer.x0 - pad &&
    cx <= outer.x1 + pad &&
    cy >= outer.y0 - pad &&
    cy <= outer.y1 + pad
  );
}

function boxesOverlap(a: BoundingBox, b: BoundingBox, margin = 4): boolean {
  return !(
    a.x1 + margin < b.x0 ||
    a.x0 - margin > b.x1 ||
    a.y1 + margin < b.y0 ||
    a.y0 - margin > b.y1
  );
}

/**
 * Merges nearby parallel ruling lines (handles thick 2-4px strokes).
 */
function clusterPositions(positions: number[], tolerance = 8): number[] {
  if (positions.length === 0) return [];
  const sorted = [...positions].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = clusters[clusters.length - 1];
    if (sorted[i] - last[last.length - 1] <= tolerance) {
      last.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }
  return clusters.map((c) => Math.round(c.reduce((a, b) => a + b, 0) / c.length));
}

interface RulingScanResult {
  horizontal: LineSegment[];
  vertical: LineSegment[];
  scale: number;
  width: number;
  height: number;
  binary: Uint8Array;
  /** Darker than this is ink. */
  threshold: number;
}

/**
 * Extracts horizontal and vertical ruling lines from a canvas image using binary run-length scans.
 */
function detectRulingLines(
  canvas: HTMLCanvasElement,
  sensitivity: number
): RulingScanResult {
  const maxDim = 1100;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height, 1));
  const w = Math.max(10, Math.round(canvas.width * scale));
  const h = Math.max(10, Math.round(canvas.height * scale));

  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d');
  if (!ctx) {
    return {
      horizontal: [],
      vertical: [],
      scale: 1,
      width: 0,
      height: 0,
      binary: new Uint8Array(0),
      threshold: 0,
    };
  }
  ctx.drawImage(canvas, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h).data;

  // Contrast-aware grayscale luminance mask (handles washed-out/faint scans)
  const gray = new Uint8Array(w * h);
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < w * h; i++) {
    const lum = 0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2];
    gray[i] = lum;
    sum += lum;
    sumSq += lum * lum;
  }
  const meanLum = sum / (w * h);
  const variance = Math.max(0, sumSq / (w * h) - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  const margin = Math.max(12, Math.min(34, stdDev * 0.6));
  const threshold = Math.min(220, Math.max(85, meanLum - margin));

  const binary = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    binary[i] = gray[i] < threshold ? 1 : 0;
  }

  const minHLen = Math.max(60, Math.round(w * (0.28 - sensitivity * 0.12)));
  const minVLen = Math.max(40, Math.round(h * (0.12 - sensitivity * 0.05)));
  const maxGap = 6;

  const horizontal: LineSegment[] = [];
  for (let y = 0; y < h; y++) {
    let runStart = -1;
    let lastInk = -1;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (binary[rowOff + x]) {
        if (runStart === -1) runStart = x;
        lastInk = x;
      } else if (runStart !== -1 && x - lastInk > maxGap) {
        if (lastInk - runStart >= minHLen) {
          horizontal.push({ pos: y, start: runStart, end: lastInk });
        }
        runStart = -1;
      }
    }
    if (runStart !== -1 && lastInk - runStart >= minHLen) {
      horizontal.push({ pos: y, start: runStart, end: lastInk });
    }
  }

  const vertical: LineSegment[] = [];
  for (let x = 0; x < w; x++) {
    let runStart = -1;
    let lastInk = -1;
    for (let y = 0; y < h; y++) {
      if (binary[y * w + x]) {
        if (runStart === -1) runStart = y;
        lastInk = y;
      } else if (runStart !== -1 && y - lastInk > maxGap) {
        if (lastInk - runStart >= minVLen) {
          vertical.push({ pos: x, start: runStart, end: lastInk });
        }
        runStart = -1;
      }
    }
    if (runStart !== -1 && lastInk - runStart >= minVLen) {
      vertical.push({ pos: x, start: runStart, end: lastInk });
    }
  }

  tmp.width = 0;
  tmp.height = 0;
  return { horizontal, vertical, scale, width: w, height: h, binary, threshold };
}

/**
 * A copy of the page with its ruling lines painted over, for text recognition.
 * Tesseract takes a boxed cell for a picture and silently drops the words in
 * it, sometimes a whole column. Only thin strokes along a detected line are
 * painted, so letters that touch a line survive. Null when the page is not
 * ruled as a grid: then the original is read, as before.
 */
export function withoutRulingLines(
  canvas: HTMLCanvasElement,
  sensitivity: number
): HTMLCanvasElement | null {
  const scan = detectRulingLines(canvas, sensitivity);
  // The scan forgives gaps, so a row of small print can pass for a line. A
  // real one is solid nearly all the way.
  const solid = (line: LineSegment, offset: (p: number) => number) => {
    let ink = 0;
    for (let p = line.start; p <= line.end; p++) ink += scan.binary[offset(p)];
    return ink / (line.end - line.start + 1) >= 0.92;
  };
  const horizontal = scan.horizontal.filter((l) => solid(l, (x) => l.pos * scan.width + x));
  const vertical = scan.vertical.filter((l) => solid(l, (y) => y * scan.width + l.pos));
  const distinct = (lines: LineSegment[]) => clusterPositions(lines.map((l) => l.pos)).length;
  if (distinct(horizontal) < 2 || distinct(vertical) < 2) return null;

  const { width, height } = canvas;
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(canvas, 0, 0);
  const image = ctx.getImageData(0, 0, width, height);
  const px = image.data;
  const dark = (i: number) =>
    0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < scan.threshold;

  const reach = Math.ceil(2 / scan.scale);
  const thickest = Math.ceil(5 / scan.scale) + 1;

  const erase = (line: LineSegment, across: number, along: number, limit: number, length: number) => {
    const centre = Math.round(line.pos / scan.scale);
    const from = Math.max(0, Math.floor(line.start / scan.scale) - reach);
    const to = Math.min(length - 1, Math.ceil(line.end / scan.scale) + reach);
    for (let p = from; p <= to; p++) {
      const at = (c: number) => (c * across + p * along) * 4;
      for (let c = Math.max(0, centre - reach); c <= Math.min(limit - 1, centre + reach); c++) {
        if (!dark(at(c))) continue;
        let a = c;
        let b = c;
        while (a > 0 && c - a <= thickest && dark(at(a - 1))) a--;
        while (b < limit - 1 && b - c <= thickest && dark(at(b + 1))) b++;
        if (b - a + 1 <= thickest) {
          // Paper colour from just beside the stroke, past its soft edge.
          const paper = at(a >= 3 ? a - 3 : Math.min(limit - 1, b + 3));
          const [r, g, bl] = [px[paper], px[paper + 1], px[paper + 2]];
          for (let q = Math.max(0, a - 2); q <= Math.min(limit - 1, b + 2); q++) {
            const i = at(q);
            px[i] = r;
            px[i + 1] = g;
            px[i + 2] = bl;
          }
        }
        c = b;
      }
    }
  };
  for (const line of vertical) erase(line, 1, width, width, height);
  for (const line of horizontal) erase(line, width, 1, height, width);
  ctx.putImageData(image, 0, 0);
  return copy;
}

function hasBorderLineRatio(
  scan: RulingScanResult,
  orientation: 'v' | 'h',
  fixedCoord: number,
  startCoord: number,
  endCoord: number
): number {
  const s = scan.scale;
  const f = Math.round(fixedCoord * s);
  const a = Math.max(0, Math.round(startCoord * s) + 3);
  const b = Math.round(endCoord * s) - 3;
  if (b <= a) return 1;

  let hits = 0;
  let total = 0;
  const tol = 3;

  for (let p = a; p <= b; p++) {
    let found = false;
    for (let d = -tol; d <= tol; d++) {
      const x = orientation === 'v' ? f + d : p;
      const y = orientation === 'v' ? p : f + d;
      if (x >= 0 && x < scan.width && y >= 0 && y < scan.height) {
        if (scan.binary[y * scan.width + x]) {
          found = true;
          break;
        }
      }
    }
    if (found) hits++;
    total++;
  }
  return total > 0 ? hits / total : 1;
}

/**
 * Groups intersecting horizontal & vertical ruling lines into distinct bordered table regions.
 */
function detectBorderedTables(
  canvas: HTMLCanvasElement,
  words: OCRWord[],
  config: TableDetectionConfig
): ExtractedTable[] {
  const scan = detectRulingLines(canvas, config.sensitivity);
  const { horizontal, vertical, scale } = scan;
  if (horizontal.length < 3 || vertical.length < 3) return [];

  const inv = 1 / scale;

  const normV = vertical.map((v) => ({
    x: Math.round(v.pos * inv),
    y0: Math.round(v.start * inv),
    y1: Math.round(v.end * inv),
  }));
  const normH = horizontal.map((h) => ({
    y: Math.round(h.pos * inv),
    x0: Math.round(h.start * inv),
    x1: Math.round(h.end * inv),
  }));

  // Cluster vertical lines by overlapping Y intervals to separate stacked tables on the same page
  const vClusters: typeof normV[] = [];
  const sortedV = [...normV].sort((a, b) => a.y0 - b.y0);
  for (const v of sortedV) {
    let placed = false;
    for (const cluster of vClusters) {
      const cY0 = Math.min(...cluster.map((l) => l.y0));
      const cY1 = Math.max(...cluster.map((l) => l.y1));
      if (v.y0 <= cY1 + 24 && v.y1 >= cY0 - 24) {
        cluster.push(v);
        placed = true;
        break;
      }
    }
    if (!placed) vClusters.push([v]);
  }

  const tables: ExtractedTable[] = [];

  for (const vGroup of vClusters) {
    const colXs = clusterPositions(vGroup.map((v) => v.x), 14);
    if (colXs.length < config.minCols + 1) continue;

    const minX = colXs[0];
    const maxX = colXs[colXs.length - 1];
    const minY = Math.min(...vGroup.map((v) => v.y0));
    const maxY = Math.max(...vGroup.map((v) => v.y1));

    const matchingH = normH.filter(
      (h) =>
        h.y >= minY - 18 &&
        h.y <= maxY + 18 &&
        h.x1 >= minX + 12 &&
        h.x0 <= maxX - 12
    );
    const rowYs = clusterPositions(matchingH.map((h) => h.y), 14);
    if (rowYs.length < config.minRows + 1) continue;

    const tableBox: BoundingBox = {
      x0: minX,
      y0: rowYs[0],
      x1: maxX,
      y1: rowYs[rowYs.length - 1],
    };

    const rowCount = rowYs.length - 1;
    const colCount = colXs.length - 1;

    const tableWords = words.filter((w) => isBoxInside(w.bbox, tableBox, 8));
    if (tableWords.length < 2) continue;

    const rows: TableCell[][] = [];
    let confSum = 0;
    let confCount = 0;

    for (let r = 0; r < rowCount; r++) {
      const y0 = rowYs[r];
      const y1 = rowYs[r + 1];
      const rowCells: TableCell[] = [];

      for (let c = 0; c < colCount; c++) {
        const x0 = colXs[c];
        const x1 = colXs[c + 1];
        const cellBox: BoundingBox = { x0, y0, x1, y1 };

        const cellWords = tableWords
          .filter((w) => isBoxInside(w.bbox, cellBox, 4))
          .sort((a, b) => {
            const dy = a.bbox.y0 - b.bbox.y0;
            if (Math.abs(dy) > 12) return dy;
            return a.bbox.x0 - b.bbox.x0;
          });

        const text = cellWords.map((w) => w.text).join(' ').trim();
        const avgConf = cellWords.length
          ? Math.round(cellWords.reduce((s, w) => s + w.confidence, 0) / cellWords.length)
          : 100;

        if (cellWords.length > 0) {
          confSum += avgConf;
          confCount++;
        }

        rowCells.push(makeCell(text, avgConf, r === 0, cellBox));
      }
      rows.push(rowCells);
    }

    // Real merged-cell detection: inspect missing interior borders between adjacent cells
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        const cell = rows[r][c];
        if (cell.hidden) continue;

        // Check horizontal span (missing vertical divider to the right)
        let cSpan = 1;
        while (c + cSpan < colCount) {
          const dividerX = colXs[c + cSpan];
          const inkRatio = hasBorderLineRatio(scan, 'v', dividerX, rowYs[r], rowYs[r + 1]);
          const nextCell = rows[r][c + cSpan];
          if (inkRatio < 0.3 && !nextCell.hidden) {
            if (nextCell.text.trim()) {
              cell.text = `${cell.text} ${nextCell.text}`.trim();
            }
            nextCell.text = '';
            nextCell.hidden = true;
            cSpan++;
          } else {
            break;
          }
        }
        cell.colSpan = cSpan;
      }
    }

    // Vertical span check (missing horizontal divider below single-column cells)
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        const cell = rows[r][c];
        if (cell.hidden || cell.colSpan > 1) continue;

        let rSpan = 1;
        while (r + rSpan < rowCount) {
          const dividerY = rowYs[r + rSpan];
          const inkRatio = hasBorderLineRatio(scan, 'h', dividerY, colXs[c], colXs[c + 1]);
          const belowCell = rows[r + rSpan][c];
          if (inkRatio < 0.3 && !belowCell.hidden && belowCell.colSpan === 1) {
            if (belowCell.text.trim()) {
              cell.text = `${cell.text} ${belowCell.text}`.trim();
            }
            belowCell.text = '';
            belowCell.hidden = true;
            rSpan++;
          } else {
            break;
          }
        }
        cell.rowSpan = rSpan;
      }
    }

    const cleanedRows = rows.filter((row) => row.some((c) => !c.hidden && c.text.length > 0));
    if (cleanedRows.length < config.minRows) continue;

    cleanedRows.forEach((row, rIdx) => {
      row.forEach((cell) => {
        cell.isHeader = rIdx === 0;
      });
    });

    const nonEmptyCells = cleanedRows.reduce(
      (acc, row) => acc + row.filter((c) => !c.hidden && c.text.length > 0).length,
      0
    );
    if (nonEmptyCells < Math.max(2, config.minRows * config.minCols - 2)) continue;

    tables.push({
      id: generateId('tbl'),
      name: `Table ${tables.length + 1}`,
      bbox: tableBox,
      rows: cleanedRows,
      columnCount: colCount,
      detectionMethod: 'bordered',
      confidence: confCount ? Math.round(confSum / confCount) : 85,
      hasHeaderRow: true,
    });
  }

  return tables;
}

/**
 * Groups OCR words into horizontal visual rows using vertical center proximity.
 */
function groupWordsIntoVisualRows(words: OCRWord[]): OCRWord[][] {
  if (words.length === 0) return [];
  const sorted = [...words].sort((a, b) => {
    const ay = (a.bbox.y0 + a.bbox.y1) / 2;
    const by = (b.bbox.y0 + b.bbox.y1) / 2;
    return ay - by;
  });

  const rows: OCRWord[][] = [];
  for (const w of sorted) {
    const wy = (w.bbox.y0 + w.bbox.y1) / 2;
    const wh = Math.max(8, w.bbox.y1 - w.bbox.y0);
    let bestRow: OCRWord[] | null = null;
    let bestDist = Infinity;

    for (const row of rows) {
      const avgY =
        row.reduce((s, rw) => s + (rw.bbox.y0 + rw.bbox.y1) / 2, 0) / row.length;
      const avgH =
        row.reduce((s, rw) => s + Math.max(8, rw.bbox.y1 - rw.bbox.y0), 0) /
        row.length;
      const dist = Math.abs(wy - avgY);
      if (dist <= Math.max(wh, avgH) * 0.58 && dist < bestDist) {
        bestDist = dist;
        bestRow = row;
      }
    }

    if (bestRow) {
      bestRow.push(w);
    } else {
      rows.push([w]);
    }
  }

  rows.forEach((r) => r.sort((a, b) => a.bbox.x0 - b.bbox.x0));
  return rows.sort(
    (a, b) =>
      Math.min(...a.map((w) => w.bbox.y0)) - Math.min(...b.map((w) => w.bbox.y0))
  );
}

/**
 * Splits a visual row into cell phrases separated by large horizontal whitespace gaps.
 */
function splitRowIntoCells(row: OCRWord[], gapMultiplier: number): OCRWord[][] {
  if (row.length === 0) return [];
  const heights = row.map((w) => Math.max(8, w.bbox.y1 - w.bbox.y0));
  const avgHeight = heights.reduce((a, b) => a + b, 0) / heights.length;
  const gapThreshold = Math.max(18, avgHeight * gapMultiplier);

  const cells: OCRWord[][] = [[row[0]]];
  for (let i = 1; i < row.length; i++) {
    const prev = row[i - 1];
    const curr = row[i];
    const gap = curr.bbox.x0 - prev.bbox.x1;
    if (gap >= gapThreshold) {
      cells.push([curr]);
    } else {
      cells[cells.length - 1].push(curr);
    }
  }
  return cells;
}

/**
 * Borderless table detection using whitespace-gap segmentation & X-axis column interval clustering.
 */
function detectBorderlessTables(
  words: OCRWord[],
  excludeBoxes: BoundingBox[],
  config: TableDetectionConfig,
  startingIndex: number
): ExtractedTable[] {
  const remainingWords = words.filter(
    (w) => !excludeBoxes.some((box) => isBoxInside(w.bbox, box, 12))
  );
  if (remainingWords.length < config.minRows * config.minCols) return [];

  const gapMult = 2.1 - config.sensitivity * 0.65;
  const visualRows = groupWordsIntoVisualRows(remainingWords);

  const annotated = visualRows.map((row) => {
    const cells = splitRowIntoCells(row, gapMult);
    const y0 = Math.min(...row.map((w) => w.bbox.y0));
    const y1 = Math.max(...row.map((w) => w.bbox.y1));
    return {
      words: row,
      cells,
      isMultiCol: cells.length >= config.minCols,
      y0,
      y1,
      height: Math.max(10, y1 - y0),
    };
  });

  const candidateBlocks: typeof annotated[] = [];
  let current: typeof annotated = [];

  for (let i = 0; i < annotated.length; i++) {
    const item = annotated[i];
    if (item.isMultiCol) {
      if (current.length > 0) {
        const prev = current[current.length - 1];
        const vGap = item.y0 - prev.y1;
        if (vGap > Math.max(prev.height, item.height) * 3.8) {
          if (current.length >= config.minRows) candidateBlocks.push(current);
          current = [];
        }
      }
      current.push(item);
    } else {
      if (current.length >= config.minRows) {
        candidateBlocks.push(current);
      }
      current = [];
    }
  }
  if (current.length >= config.minRows) candidateBlocks.push(current);

  const tables: ExtractedTable[] = [];

  for (const block of candidateBlocks) {
    const allCells = block.flatMap((r) =>
      r.cells.map((cw) => ({
        x0: Math.min(...cw.map((w) => w.bbox.x0)),
        x1: Math.max(...cw.map((w) => w.bbox.x1)),
        words: cw,
      }))
    );

    const minX = Math.min(...allCells.map((c) => c.x0));
    const maxX = Math.max(...allCells.map((c) => c.x1));
    const spanW = Math.max(1, maxX - minX);

    const occ = new Uint16Array(Math.ceil(spanW) + 2);
    for (const c of allCells) {
      const s = Math.max(0, Math.floor(c.x0 - minX));
      const e = Math.min(occ.length - 1, Math.ceil(c.x1 - minX));
      for (let x = s; x <= e; x++) occ[x]++;
    }

    // Resolution-adaptive valley width proportional to average row text height
    const avgBlockH = block.reduce((s, r) => s + r.height, 0) / block.length;
    const minValley = Math.max(8, Math.round(avgBlockH * 0.55));

    const colBands: { x0: number; x1: number }[] = [];
    let inBand = false;
    let bandStart = 0;
    let zeroRun = 0;

    for (let x = 0; x < occ.length; x++) {
      if (occ[x] > 0) {
        if (!inBand) {
          inBand = true;
          bandStart = x;
        }
        zeroRun = 0;
      } else if (inBand) {
        zeroRun++;
        if (zeroRun >= minValley) {
          colBands.push({ x0: minX + bandStart, x1: minX + (x - zeroRun) });
          inBand = false;
        }
      }
    }
    if (inBand) {
      colBands.push({ x0: minX + bandStart, x1: maxX });
    }

    if (colBands.length < config.minCols) continue;

    const filledGrid: TableCell[][] = [];
    let confSum = 0;
    let confCount = 0;
    let totalFilled = 0;

    for (let rIdx = 0; rIdx < block.length; rIdx++) {
      const rowItem = block[rIdx];
      const rowCells = colBands.map(() => [] as OCRWord[]);
      for (const w of rowItem.words) {
        const wCenter = (w.bbox.x0 + w.bbox.x1) / 2;
        let bestCol = 0;
        let bestDist = Infinity;
        for (let c = 0; c < colBands.length; c++) {
          const band = colBands[c];
          const dist =
            wCenter >= band.x0 && wCenter <= band.x1
              ? 0
              : Math.min(Math.abs(wCenter - band.x0), Math.abs(wCenter - band.x1));
          if (dist < bestDist) {
            bestDist = dist;
            bestCol = c;
          }
        }
        rowCells[bestCol].push(w);
      }

      const constructed: TableCell[] = rowCells.map((cw, cIdx) => {
        const sortedWords = cw.sort((a, b) => a.bbox.x0 - b.bbox.x0);
        const text = sortedWords.map((w) => w.text).join(' ').trim();
        const avgConf = sortedWords.length
          ? Math.round(
              sortedWords.reduce((s, w) => s + w.confidence, 0) / sortedWords.length
            )
          : 100;
        if (sortedWords.length > 0) {
          confSum += avgConf;
          confCount++;
          totalFilled++;
        }
        const cellBox: BoundingBox = {
          x0: colBands[cIdx].x0,
          y0: rowItem.y0,
          x1: colBands[cIdx].x1,
          y1: rowItem.y1,
        };
        return makeCell(text, avgConf, rIdx === 0, cellBox);
      });
      filledGrid.push(constructed);
    }

    const density = totalFilled / (filledGrid.length * colBands.length);
    if (density < 0.48) continue;

    const wellFormedRows = filledGrid.filter(
      (r) => r.filter((c) => c.text.length > 0).length >= Math.min(2, colBands.length)
    ).length;
    if (wellFormedRows < config.minRows) continue;

    if (filledGrid.length < 3 && colBands.length < 3) continue;

    const tableBox: BoundingBox = {
      x0: minX,
      y0: block[0].y0,
      x1: maxX,
      y1: block[block.length - 1].y1,
    };

    if (excludeBoxes.some((b) => boxesOverlap(b, tableBox, 8))) continue;

    tables.push({
      id: generateId('tbl'),
      name: `Table ${startingIndex + tables.length + 1}`,
      bbox: tableBox,
      rows: filledGrid,
      columnCount: colBands.length,
      detectionMethod: 'borderless',
      confidence: confCount ? Math.round(confSum / confCount) : 78,
      hasHeaderRow: true,
    });
  }

  return tables;
}

export class TableDetectionService {
  static detectTables(
    canvas: HTMLCanvasElement,
    words: OCRWord[],
    config: TableDetectionConfig
  ): { tables: ExtractedTable[]; nonTableText: string } {
    if (words.length === 0) {
      return { tables: [], nonTableText: '' };
    }

    let tables: ExtractedTable[] = [];

    if (config.mode === 'bordered' || config.mode === 'hybrid') {
      const bordered = detectBorderedTables(canvas, words, config);
      tables.push(...bordered);
    }

    if (config.mode === 'borderless' || config.mode === 'hybrid') {
      const existingBoxes = tables.map((t) => t.bbox);
      const borderless = detectBorderlessTables(
        words,
        existingBoxes,
        config,
        tables.length
      );
      tables.push(...borderless);
    }

    // Sort top-to-bottom and assign sequential names
    tables.sort((a, b) => a.bbox.y0 - b.bbox.y0);
    tables = tables.map((t, idx) => ({ ...t, name: `Table ${idx + 1}` }));

    // Extract ordinary non-table prose separately
    const tableBoxes = tables.map((t) => t.bbox);
    const proseWords = words.filter(
      (w) => !tableBoxes.some((box) => isBoxInside(w.bbox, box, 10))
    );
    const proseRows = groupWordsIntoVisualRows(proseWords);
    const nonTableText = proseRows
      .map((row) => row.map((w) => w.text).join(' ').trim())
      .filter(Boolean)
      .join('\n');

    return { tables, nonTableText };
  }

  // ---- Editable Table Operations ----

  static createEmptyTable(rows = 3, cols = 3, name = 'New Table'): ExtractedTable {
    const grid: TableCell[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: TableCell[] = [];
      for (let c = 0; c < cols; c++) {
        row.push(makeCell(r === 0 ? `Column ${c + 1}` : '', 100, r === 0));
      }
      grid.push(row);
    }
    return {
      id: generateId('tbl'),
      name,
      bbox: { x0: 0, y0: 0, x1: 0, y1: 0 },
      rows: grid,
      columnCount: cols,
      detectionMethod: 'manual',
      confidence: 100,
      hasHeaderRow: true,
    };
  }

  static updateCellText(
    table: ExtractedTable,
    rowIdx: number,
    colIdx: number,
    text: string
  ): ExtractedTable {
    const rows = table.rows.map((row, r) =>
      r === rowIdx
        ? row.map((cell, c) => (c === colIdx ? { ...cell, text } : cell))
        : row
    );
    return { ...table, rows };
  }

  static addRow(table: ExtractedTable, afterIndex?: number): ExtractedTable {
    const insertAt = afterIndex === undefined ? table.rows.length : afterIndex + 1;
    const newRow: TableCell[] = Array.from({ length: table.columnCount }, () =>
      makeCell('', 100, false)
    );
    const rows = [...table.rows];
    rows.splice(insertAt, 0, newRow);
    return { ...table, rows };
  }

  static removeRow(table: ExtractedTable, rowIdx: number): ExtractedTable {
    if (table.rows.length <= 1) return table;
    const rows = table.rows.filter((_, r) => r !== rowIdx);
    return { ...table, rows };
  }

  static addColumn(table: ExtractedTable, afterIndex?: number): ExtractedTable {
    const insertAt = afterIndex === undefined ? table.columnCount : afterIndex + 1;
    const rows = table.rows.map((row, rIdx) => {
      const next = [...row];
      next.splice(
        insertAt,
        0,
        makeCell(rIdx === 0 && table.hasHeaderRow ? `Col ${insertAt + 1}` : '', 100, rIdx === 0 && table.hasHeaderRow)
      );
      return next;
    });
    return { ...table, rows, columnCount: table.columnCount + 1 };
  }

  static removeColumn(table: ExtractedTable, colIdx: number): ExtractedTable {
    if (table.columnCount <= 1) return table;
    const rows = table.rows.map((row) => row.filter((_, c) => c !== colIdx));
    return { ...table, rows, columnCount: table.columnCount - 1 };
  }

  static mergeCells(
    table: ExtractedTable,
    r0: number,
    c0: number,
    r1: number,
    c1: number
  ): ExtractedTable {
    const minR = Math.min(r0, r1);
    const maxR = Math.max(r0, r1);
    const minC = Math.min(c0, c1);
    const maxC = Math.max(c0, c1);
    if (minR === maxR && minC === maxC) return table;

    const parts: string[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const cell = table.rows[r]?.[c];
        if (cell && !cell.hidden && cell.text.trim()) {
          parts.push(cell.text.trim());
        }
      }
    }

    const rows = table.rows.map((row, r) =>
      row.map((cell, c) => {
        if (r === minR && c === minC) {
          return {
            ...cell,
            text: parts.join(' '),
            rowSpan: maxR - minR + 1,
            colSpan: maxC - minC + 1,
            hidden: false,
          };
        }
        if (r >= minR && r <= maxR && c >= minC && c <= maxC) {
          return { ...cell, text: '', rowSpan: 1, colSpan: 1, hidden: true };
        }
        return cell;
      })
    );
    return { ...table, rows };
  }

  static splitCell(table: ExtractedTable, rowIdx: number, colIdx: number): ExtractedTable {
    const target = table.rows[rowIdx]?.[colIdx];
    if (!target || (target.rowSpan === 1 && target.colSpan === 1)) return table;

    const maxR = rowIdx + target.rowSpan - 1;
    const maxC = colIdx + target.colSpan - 1;

    const rows = table.rows.map((row, r) =>
      row.map((cell, c) => {
        if (r === rowIdx && c === colIdx) {
          return { ...cell, rowSpan: 1, colSpan: 1, hidden: false };
        }
        if (r >= rowIdx && r <= maxR && c >= colIdx && c <= maxC) {
          return { ...cell, rowSpan: 1, colSpan: 1, hidden: false };
        }
        return cell;
      })
    );
    return { ...table, rows };
  }

  static toMatrix(table: ExtractedTable): string[][] {
    return table.rows.map((row) =>
      row.map((cell) => (cell.hidden ? '' : cell.text))
    );
  }
}
