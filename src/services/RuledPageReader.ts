import { ExtractedTable, OCRWord, TableCell } from '../types/ocr';
import { readGlyph } from './DigitReader';
import { generateId } from './ImageImportService';
import { Blob, cellBlobs, characters, cuts, glyph, isDash, slice } from './RuledCells';
import { findGrids, flatten, FlatTable, GrayImage, RuledGrid } from './RuledGrid';

/** Reads the text in a small picture; the page reader does not care how. */
export type ReadText = (image: HTMLCanvasElement) => Promise<Pick<OCRWord, 'text' | 'confidence' | 'bbox'>[]>;

const ROW = 60; // height of a table row once flattened, in pixels
const GAP = 24; // white space put between rows for the text reader

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas context unavailable.');
  return [canvas, ctx];
}

function toGray(source: HTMLCanvasElement, scale = 1): GrayImage {
  const [canvas, ctx] = makeCanvas(source.width * scale, source.height * scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { width, height } = canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  canvas.width = canvas.height = 0;
  return { data, width, height };
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/** The largest table laid flat with its lines gone: they hide words from the text reader. */
function writingOnly(page: HTMLCanvasElement): HTMLCanvasElement | null {
  const scale = Math.min(1, 1800 / Math.max(page.width, page.height));
  const grid = findGrids(toGray(page, scale)).sort((a, b) => b.corners.length * b.corners[0].length - a.corners.length * a.corners[0].length)[0];
  if (!grid) return null;
  const { corners } = grid;
  const height = (corners[corners.length - 1][0].y - corners[0][0].y) / (corners.length - 1) / scale;
  const table = flatten(toGray(page), grid, 1 / scale, height);
  const [canvas, ctx] = makeCanvas(table.image.width, table.image.height);
  const out = ctx.createImageData(canvas.width, canvas.height);
  out.data.fill(255);
  for (const blob of cellBlobs(table).flat(2)) for (const i of blob.pixels) out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 0;
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/**
 * Quarter turns (clockwise, 0-3) that put a page the right way up. Books are
 * often photographed sideways; only a page the right way up gives real words.
 */
export async function quarterTurns(page: HTMLCanvasElement, read: ReadText, likely = 0): Promise<number> {
  const sample = writingOnly(page) ?? page;
  const scale = Math.min(1, 1800 / Math.max(sample.width, sample.height));
  const score = async (turn: number) => {
    const side = turn % 2 === 1;
    const [canvas, ctx] = makeCanvas((side ? sample.height : sample.width) * scale, (side ? sample.width : sample.height) * scale);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turn * Math.PI) / 2);
    ctx.scale(scale, scale);
    ctx.drawImage(sample, -sample.width / 2, -sample.height / 2);
    const words = await read(canvas);
    canvas.width = canvas.height = 0;
    // The reader also makes out words that lie on their side, but those are tall.
    const lying = (w: (typeof words)[number]) => w.bbox.x1 - w.bbox.x0 > w.bbox.y1 - w.bbox.y0;
    return words.filter((w) => w.confidence >= 75 && letters(w.text) >= 3 && lying(w)).reduce((n, w) => n + letters(w.text), 0);
  };
  // The pages of one book are usually all held the same way.
  if (likely > 0 && (await score(likely)) >= 60) return likely;
  const asIs = await score(0);
  if (asIs >= 60) return 0;
  let best = 0;
  let most = Math.max(12, asIs * 1.5);
  for (const turn of [3, 1, 2]) {
    const s = await score(turn);
    if (s > most) [best, most] = [turn, s];
  }
  return best;
}

interface Reading {
  text: string;
  confidence: number;
}
const EMPTY: Reading = { text: '', confidence: 100 };

const readOne = (b: Blob, width: number) => readGlyph([0, -0.18, 0.18].map((lean) => glyph(b, width, lean)));

/** One piece of writing as one or more figures: "50" is often a single stroke. */
function readPiece(b: Blob, width: number): { text: string; sure: number } {
  const whole = readOne(b, width);
  const [bw, bh] = [b.x1 - b.x0 + 1, b.y1 - b.y0 + 1];
  const one = { text: whole.char, sure: whole.sure };
  const tooWide = bw > bh * 1.6;
  const wide = bw > bh * 1.25; // only a sprawling 4 is as wide as this
  if (bw < bh * 1.1 || (!wide && whole.sure >= 0.7)) return one;

  // Try every way of parting it at its thin spots; keep the one read best.
  const at = cuts(b, width);
  const best: ({ text: string; sure: number; score: number } | null)[] = at.map(() => null);
  best[0] = { text: '', sure: 1, score: 0 };
  for (let j = 1; j < at.length; j++) {
    for (let i = 0; i < j; i++) {
      const before = best[i];
      if (!before || (i === 0 && j === at.length - 1)) continue;
      const part = slice(b, width, at[i], at[j]);
      if (!part || part.y1 - part.y0 + 1 < bh * 0.45 || part.x1 - part.x0 + 1 > bh * 1.3) continue;
      const r = readOne(part, width);
      if (r.char === '?') continue;
      // Every extra cut has to earn its place.
      const score = before.score + Math.log(r.sure) - 0.35;
      if (!best[j] || score > best[j]!.score) best[j] = { text: before.text + r.char, sure: Math.min(before.sure, r.sure), score };
    }
  }
  const parted = best[at.length - 1];
  if (tooWide) return parted ?? { text: '?', sure: 0.3 };
  if (parted && parted.sure > (wide ? 0.55 : Math.max(0.7, whole.sure + 0.25))) return parted;
  return wide ? { ...one, sure: Math.min(one.sure, 0.6) } : one;
}

export function readFigures(blobs: Blob[], width: number, bottom: number): Reading {
  const chars = characters(blobs, ROW);
  if (chars.length === 0) return EMPTY;
  if (chars.every((c) => isDash(c, ROW))) return { text: '-', confidence: 90 };
  let text = '';
  let sure = 1;
  chars.forEach((c, i) => {
    // A short stroke beside a figure: a minus in front, otherwise a stray mark.
    if (isDash(c, ROW)) {
      if (i === 0 && chars.length > 1) sure = Math.min(sure, 0.5);
      return;
    }
    const before = chars[i - 1];
    const point = before && blobs.find((b) => {
      const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1;
      return size < ROW * 0.2 && b.x0 > before.x1 - 2 && b.x1 < c.x0 + 2 && b.y0 > c.y0 + (c.y1 - c.y0) * 0.6 && b.y1 < bottom - 5;
    });
    const r = readPiece(c, width);
    text += (point ? '.' : '') + r.text;
    if (point) sure = Math.min(sure, 0.7);
    sure = Math.min(sure, r.sure);
  });
  // The reader is a little too sure of itself; 65 and under is shown as unclear.
  return { text, confidence: text.includes('?') ? Math.min(40, Math.round(sure * 100)) : Math.round(sure * 90) };
}

/** Only the writing of one column, on white, each row in its own strip. */
function columnPicture(table: FlatTable, cells: Blob[][][], col: number): HTMLCanvasElement | null {
  if (!cells.some((r) => r[col].length > 0)) return null;
  const { image, rows, cols } = table;
  const pad = 30;
  const [canvas, ctx] = makeCanvas(cols[col + 1] - cols[col] + pad * 2, rows[rows.length - 1] + GAP * rows.length);
  const out = ctx.createImageData(canvas.width, canvas.height);
  out.data.fill(255);
  cells.forEach((row, r) => {
    for (const blob of row[col]) {
      let paper = 0;
      for (const i of blob.pixels) paper = Math.max(paper, image.data[i]);
      for (const i of blob.pixels) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = i + dy * image.width + dx;
            if (j < 0 || j >= image.data.length) continue;
            const x = (j % image.width) - cols[col] + pad;
            const y = Math.floor(j / image.width) + GAP * (r + 1);
            if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
            const shade = Math.min(255, Math.max(0, ((image.data[j] - paper * 0.45) / (paper * 0.75)) * 255));
            const at = (y * canvas.width + x) * 4;
            if (shade < out.data[at]) out.data[at] = out.data[at + 1] = out.data[at + 2] = shade;
          }
        }
      }
    }
  });
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** Something typed with a figure in it: 35, K1,200.00, +0.02, AL-6061. */
const isClear = (t: Reading) => /\d/.test(t.text) && t.confidence >= 85;

const isWord = (t: Reading) => t.confidence >= 50 && /\p{L}{3}/u.test(t.text);

async function readTable(table: FlatTable, read: ReadText): Promise<Reading[][]> {
  const cells = cellBlobs(table);
  const dotted = cellBlobs(table, true);
  const { rows, cols, image } = table;
  const out: Reading[][] = cells.map((r) => r.map(() => EMPTY));
  const figures: { c: number; typed: Reading[]; used: number[]; clear: number }[] = [];

  for (let c = 0; c < cols.length - 1; c++) {
    const picture = columnPicture(table, dotted, c);
    if (!picture) continue;
    const words = await read(picture);
    picture.width = picture.height = 0;
    const typed: Reading[] = cells.map((_, r) => {
      const [top, bottom] = [rows[r] + GAP * (r + 0.5), rows[r + 1] + GAP * (r + 1.5)];
      const mine = words
        .filter((w) => (w.bbox.y0 + w.bbox.y1) / 2 >= top && (w.bbox.y0 + w.bbox.y1) / 2 < bottom)
        .sort((a, b) => (Math.abs(a.bbox.y0 - b.bbox.y0) > ROW * 0.3 ? a.bbox.y0 - b.bbox.y0 : a.bbox.x0 - b.bbox.x0));
      if (mine.length === 0) return EMPTY;
      // A speck after a name reads as a quote or a dash.
      const text = mine.map((w) => w.text).join(' ');
      return { text: letters(text) >= 3 ? text.replace(/^[\s\-–—'’‘"“”`.,:;~_|]+|[\s\-–—'’‘"“”`,:;~_|]+$/g, '') : text, confidence: Math.round(mine.reduce((s, w) => s + w.confidence, 0) / mine.length) };
    });

    const used = cells.map((_, r) => r).filter((r) => r > 0 && cells[r][c].length > 0);
    const words3 = used.filter((r) => isWord(typed[r])).length;
    if (words3 >= Math.max(1, used.length * 0.4)) {
      typed.forEach((t, r) => (out[r][c] = t));
      continue;
    }

    figures.push({ c, typed, used, clear: used.filter((r) => isClear(typed[r])).length });
  }

  // Printed or written by hand? Judged by how well the text reader copes with
  // the column, or with all of them where a column holds next to nothing.
  const total = figures.reduce((n, f) => n + f.used.length, 0);
  const allPrinted = figures.reduce((n, f) => n + f.clear, 0) >= total * 0.7;
  for (const { c, typed, used, clear } of figures) {
    const printed = allPrinted || (used.length >= 3 && clear >= used.length * 0.8);
    const hand = cells.map((row, r) => readFigures(row[c], image.width, rows[r + 1]));
    cells.forEach((_, r) => {
      const [t, h] = [typed[r], hand[r]];
      if (r === 0 && isWord(t)) out[r][c] = t; // the heading
      else if (printed) out[r][c] = t.text ? t : h;
      else if (h.text && t.text.replace(/\s/g, '') === h.text) out[r][c] = { text: h.text, confidence: Math.min(95, h.confidence + 25) };
      else out[r][c] = h;
    });
  }
  return out;
}

export interface RuledPage {
  tables: ExtractedTable[];
  /** Every filled cell as one word, placed on the page. */
  words: OCRWord[];
  /** The page with its tables painted out, for reading what is around them. */
  rest: HTMLCanvasElement;
}

/** Reads the ruled tables of a photographed page. Null when it has none. */
export async function readRuledPage(page: HTMLCanvasElement, read: ReadText): Promise<RuledPage | null> {
  const scale = Math.min(1, 1800 / Math.max(page.width, page.height));
  const grids = findGrids(toGray(page, scale));
  if (grids.length === 0) return null;
  const full = toGray(page);

  const tables: ExtractedTable[] = [];
  const words: OCRWord[] = [];
  const done: RuledGrid[] = [];
  for (const grid of grids) {
    const readings = await readTable(flatten(full, grid, 1 / scale, ROW), read);
    const filled = readings.flat().filter((c) => c.text);
    if (filled.length < 4) continue;
    const box = (r: number, c: number) => {
      const p = [grid.corners[r][c], grid.corners[r][c + 1], grid.corners[r + 1][c], grid.corners[r + 1][c + 1]];
      const [xs, ys] = [p.map((q) => q.x / scale), p.map((q) => q.y / scale)];
      return { x0: Math.round(Math.min(...xs)), y0: Math.round(Math.min(...ys)), x1: Math.round(Math.max(...xs)), y1: Math.round(Math.max(...ys)) };
    };
    const rows: TableCell[][] = readings
      .map((row, r) => row.map((cell, c) => ({ id: generateId('cell'), text: cell.text, confidence: cell.confidence, rowSpan: 1, colSpan: 1, bbox: box(r, c) })))
      .filter((row) => row.some((cell) => cell.text));
    rows.forEach((row, r) =>
      row.forEach((cell) => {
        if (cell.text) words.push({ text: cell.text, confidence: cell.confidence, bbox: cell.bbox!, lineIndex: r, blockIndex: tables.length });
      })
    );
    const heading = rows[0].filter((c) => c.text).every((c) => !/^\d/.test(c.text));
    if (heading) rows[0].forEach((cell) => ((cell as TableCell).isHeader = true));
    const outer = grid.corners.flat();
    tables.push({
      id: generateId('tbl'),
      name: `Table ${tables.length + 1}`,
      bbox: {
        x0: Math.round(Math.min(...outer.map((p) => p.x)) / scale),
        y0: Math.round(Math.min(...outer.map((p) => p.y)) / scale),
        x1: Math.round(Math.max(...outer.map((p) => p.x)) / scale),
        y1: Math.round(Math.max(...outer.map((p) => p.y)) / scale),
      },
      rows,
      columnCount: rows[0].length,
      detectionMethod: 'bordered',
      confidence: Math.round(filled.reduce((s, c) => s + c.confidence, 0) / filled.length),
      hasHeaderRow: heading,
    });
    done.push(grid);
  }
  if (tables.length === 0) return null;

  const [rest, ctx] = makeCanvas(page.width, page.height);
  ctx.drawImage(page, 0, 0);
  for (const { corners } of done) {
    const last = corners[0].length - 1;
    const p = corners[0][0];
    const at = (Math.round(p.y / scale) * page.width + Math.round(p.x / scale) + 12) | 0;
    const shade = full.data[Math.max(0, Math.min(full.data.length - 1, at))];
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.beginPath();
    for (const q of [...corners[0], ...corners.map((r) => r[last]), ...[...corners[corners.length - 1]].reverse(), ...corners.map((r) => r[0]).reverse()]) ctx.lineTo(q.x / scale, q.y / scale);
    ctx.fill();
  }
  return { tables, words, rest };
}
