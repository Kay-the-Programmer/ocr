import { FlatTable, inkMask } from './RuledGrid';

/** One connected piece of writing in a flattened table. */
export interface Blob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Pixel positions in the flat image. */
  pixels: number[];
}

const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Ink of a flattened table without its ruling lines. */
function writing(table: FlatTable): Uint8Array {
  const { image, rows, cols } = table;
  const { width: w, height: h } = image;
  const ink = inkMask(image, 22, 0.17);
  const drift = 5; // how far a line can stray from where it was fitted
  const erase = (at: number, length: number, limit: number, index: (across: number, along: number) => number) => {
    const runs: ([number, number] | null)[] = [];
    for (let p = 0; p < length; p++) {
      let best: [number, number] | null = null;
      for (let q = Math.max(0, at - drift); q <= Math.min(limit - 1, at + drift); q++) {
        if (!ink[index(q, p)]) continue;
        let a = q;
        let b = q;
        while (a > 0 && ink[index(a - 1, p)]) a--;
        while (b < limit - 1 && ink[index(b + 1, p)]) b++;
        if (b - a < 8 && (!best || Math.abs((a + b) / 2 - at) < Math.abs((best[0] + best[1]) / 2 - at))) best = [a, b];
        q = b;
      }
      runs.push(best);
    }
    // Where the line itself runs and how thick it is, from what lies around:
    // the foot of a figure just above it is then not mistaken for it.
    const reach = 60;
    for (let p0 = 0; p0 < length; p0 += 10) {
      const near = runs.slice(Math.max(0, p0 - reach), p0 + reach).filter((r) => r !== null);
      if (near.length < reach * 0.4) continue;
      const top = middle(near.map((r) => r[0]));
      const bottom = middle(near.map((r) => r[1]));
      for (let p = p0; p < Math.min(length, p0 + 10); p++) {
        const r = runs[p];
        if (r && r[0] >= top - 2 && r[1] <= bottom + 2) for (let k = r[0]; k <= r[1]; k++) ink[index(k, p)] = 0;
      }
    }
  };
  rows.forEach((y) => erase(y, w, h, (q, p) => q * w + p));
  cols.forEach((x) => erase(x, h, w, (q, p) => p * w + q));
  return ink;
}

/**
 * Writing sorted into cells by where each piece's middle lies, because figures
 * written by hand often stand on a line or hang over it. `withDots` keeps the
 * smallest marks too: the decimal points of small print.
 */
export function cellBlobs(table: FlatTable, withDots = false): Blob[][][] {
  const { image, rows, cols } = table;
  const { width: w, height: h } = image;
  const ink = writing(table);
  const cells: Blob[][][] = rows.slice(1).map(() => cols.slice(1).map(() => []));
  const stack: number[] = [];
  for (let s = 0; s < ink.length; s++) {
    if (!ink[s]) continue;
    ink[s] = 0;
    stack.push(s);
    const blob: Blob = { x0: w, y0: h, x1: 0, y1: 0, pixels: [] };
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      blob.pixels.push(i);
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || !ink[ny * w + nx]) continue;
          ink[ny * w + nx] = 0;
          stack.push(ny * w + nx);
        }
      }
    }
    const [bw, bh] = [blob.x1 - blob.x0 + 1, blob.y1 - blob.y0 + 1];
    if (withDots ? blob.pixels.length < 3 : blob.pixels.length < 10 || Math.max(bw, bh) < 5) continue;
    const [cx, cy] = [(blob.x0 + blob.x1) / 2, (blob.y0 + blob.y1) / 2];
    const r = rows.findIndex((y, k) => k > 0 && cy < y) - 1;
    const c = cols.findIndex((x, k) => k > 0 && cx < x) - 1;
    if (r < 0 || c < 0) continue;
    // What is left of a line, or the tail of a heading written above the table.
    const edge = blob.y1 - rows[r] < 9 || rows[r + 1] - blob.y0 < 9 || blob.x1 - cols[c] < 9 || cols[c + 1] - blob.x0 < 9;
    if (edge && Math.min(bw, bh) < 8) continue;
    if (blob.y0 <= 6 && bh < (rows[1] - rows[0]) * 0.6) continue;
    if (bh < 12 && bw > (cols[c + 1] - cols[c]) * 0.9) continue; // a stretch of line
    // Above the first row, the end of a column line looks like a "1".
    if (r === 0 && bw <= 9 && blob.y0 <= 12 && (blob.x0 - cols[c] < 18 || cols[c + 1] - blob.x1 < 18)) continue;
    cells[r][c].push(blob);
  }
  return cells;
}

const joined = (a: Blob, b: Blob): Blob => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
  pixels: a.pixels.concat(b.pixels),
});

/**
 * The separate characters of a figure, left to right. Broken strokes are put
 * together; specks and scraps of line are left out.
 */
export function characters(blobs: Blob[], rowHeight: number): Blob[] {
  const size = (b: Blob) => Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1;
  const big = blobs.filter((b) => size(b) >= rowHeight * 0.27);
  const out: Blob[] = [];
  for (const b of [...big].sort((p, q) => p.x0 - q.x0)) {
    const last = out[out.length - 1];
    const shared = last ? Math.min(last.x1, b.x1) - Math.max(last.x0, b.x0) + 1 : 0;
    if (last && shared > Math.min(last.x1 - last.x0, b.x1 - b.x0) * 0.45) out[out.length - 1] = joined(last, b);
    else out.push(b);
  }
  return out;
}

export const isDash = (b: Blob, rowHeight: number): boolean =>
  b.y1 - b.y0 < rowHeight * 0.2 && b.x1 - b.x0 > (b.y1 - b.y0) * 1.5;

export const SIZE = 28;

function leaning(b: Blob, width: number, lean: number): Blob {
  const out: Blob = { ...b, x0: Infinity, x1: 0, pixels: [] };
  for (const i of b.pixels) {
    const y = Math.floor(i / width);
    const x = Math.round((i % width) + (y - (b.y0 + b.y1) / 2) * lean);
    if (x < 0 || x >= width) continue;
    out.pixels.push(y * width + x);
    out.x0 = Math.min(out.x0, x);
    out.x1 = Math.max(out.x1, x);
  }
  return out;
}

/** A character fitted into the square the digit reader was trained on. */
export function glyph(piece: Blob, width: number, lean = 0): Float32Array {
  const b = lean === 0 ? piece : leaning(piece, width, lean);
  const [bw, bh] = [b.x1 - b.x0 + 1, b.y1 - b.y0 + 1];
  const scale = 20 / Math.max(bw, bh);
  const [ox, oy] = [(SIZE - bw * scale) / 2, (SIZE - bh * scale) / 2];
  const src = new Uint8Array((bw + 1) * (bh + 1));
  for (const i of b.pixels) src[(Math.floor(i / width) - b.y0) * (bw + 1) + (i % width) - b.x0] = 1;
  const out = new Float32Array(SIZE * SIZE);
  const n = 4; // samples per side of each small square
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let sum = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const sx = Math.floor((x + (i + 0.5) / n - ox) / scale);
          const sy = Math.floor((y + (j + 0.5) / n - oy) / scale);
          if (sx >= 0 && sy >= 0 && sx < bw && sy < bh) sum += src[sy * (bw + 1) + sx];
        }
      }
      out[y * SIZE + x] = sum / (n * n);
    }
  }
  return out;
}

/**
 * Places where figures that touch could be parted: the thinnest spots, with
 * both ends included.
 */
export function cuts(b: Blob, width: number): number[] {
  const bw = b.x1 - b.x0 + 1;
  const profile = new Float32Array(bw);
  for (const i of b.pixels) profile[(i % width) - b.x0]++;
  const soft = profile.map((_, x) => (profile[Math.max(0, x - 1)] + profile[x] * 2 + profile[Math.min(bw - 1, x + 1)]) / 4);
  const apart = Math.max(4, Math.round((b.y1 - b.y0 + 1) * 0.18));
  const spots: number[] = [];
  for (const x of [...soft.keys()].sort((p, q) => soft[p] - soft[q])) {
    if (spots.length === 7) break;
    if (x >= apart && x < bw - apart && spots.every((s) => Math.abs(s - x) >= apart)) spots.push(x);
  }
  return [0, ...spots.sort((p, q) => p - q), bw];
}

/** The part of a piece between two cuts. */
export function slice(b: Blob, width: number, from: number, to: number): Blob | null {
  const out: Blob = { x0: Infinity, y0: Infinity, x1: 0, y1: 0, pixels: [] };
  for (const i of b.pixels) {
    const x = i % width;
    if (x - b.x0 < from || x - b.x0 >= to) continue;
    const y = (i - x) / width;
    out.pixels.push(i);
    out.x0 = Math.min(out.x0, x);
    out.x1 = Math.max(out.x1, x);
    out.y0 = Math.min(out.y0, y);
    out.y1 = Math.max(out.y1, y);
  }
  return out.pixels.length >= 12 ? out : null;
}
