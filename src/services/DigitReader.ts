import * as real from './digitModel';
import * as drawn from './digitModelDrawn';
import { SIZE } from './RuledCells';

/**
 * Reads one handwritten figure at a time, on the device. The network is small
 * (about 25,000 weights) and is made by scripts/train-digits.mjs, which must
 * keep the same layout: conv 5x5, pool, conv 5x5, pool, 64, classes.
 *
 * Two of them read every figure: one learned from drawn figures only, the other
 * from real handwriting as well. Where they disagree the figure is unsure.
 */
const C1 = 8, C2 = 20, K = 5, A = 24, B = 12, D = 8, F = C2 * 16, H = 64;
const DIGIT_CLASSES = real.DIGIT_CLASSES;
const O = DIGIT_CLASSES.length;

function unpack({ DIGIT_WEIGHTS, DIGIT_SCALES }: typeof real | typeof drawn): Float32Array[] {
  const bytes = Int8Array.from(atob(DIGIT_WEIGHTS), (c) => c.charCodeAt(0));
  let at = 0;
  return [C1 * K * K, C1, C2 * C1 * K * K, C2, H * F, H, O * H, O].map((n, i) => {
    const part = Float32Array.from(bytes.subarray(at, at + n), (b) => b * DIGIT_SCALES[i]);
    at += n;
    return part;
  });
}
let readers: Float32Array[][] | null = null;

/** Convolution, then the largest of every 2x2. Only ink is worked through: most of a picture is blank. */
function layer(input: Float32Array, side: number, depth: number, w: Float32Array, b: Float32Array, n: number, out: number): Float32Array {
  const full = new Float32Array(n * out * out);
  for (let c = 0; c < n; c++) full.fill(b[c], c * out * out, (c + 1) * out * out);
  for (let d = 0; d < depth; d++) {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const v = input[(d * side + y) * side + x];
        if (v === 0) continue;
        const [j0, j1] = [Math.max(0, y - out + 1), Math.min(K - 1, y)];
        const [i0, i1] = [Math.max(0, x - out + 1), Math.min(K - 1, x)];
        for (let c = 0; c < n; c++) {
          const from = (c * depth + d) * K * K;
          for (let j = j0; j <= j1; j++) {
            const row = (c * out + y - j) * out + x;
            for (let i = i0; i <= i1; i++) full[row - i] += w[from + j * K + i] * v;
          }
        }
      }
    }
  }
  const half = out / 2;
  const res = new Float32Array(n * half * half);
  for (let c = 0, q = 0; c < n; c++) {
    for (let y = 0; y < out; y++) {
      for (let x = 0; x < out; x++, q++) {
        const k = (c * half + (y >> 1)) * half + (x >> 1);
        if (full[q] > res[k]) res[k] = full[q];
      }
    }
  }
  return res;
}

function shares(glyph: Float32Array, [w1, b1, w2, b2, w3, b3, w4, b4]: Float32Array[]): number[] {
  const p1 = layer(glyph, SIZE, 1, w1, b1, C1, A);
  const p2 = layer(p1, B, C1, w2, b2, C2, D);
  const h = b3.map((b, k) => {
    let s = b;
    for (let f = 0; f < F; f++) s += w3[k * F + f] * p2[f];
    return Math.max(0, s);
  });
  const o = b4.map((b, k) => {
    let s = b;
    for (let q = 0; q < H; q++) s += w4[k * H + q] * h[q];
    return s;
  });
  const max = Math.max(...o);
  const all = o.reduce((t, v) => t + Math.exp(v - max), 0);
  return Array.from(o, (v) => Math.exp(v - max) / all);
}

/**
 * The likeliest character and how sure, 0..1, from several views of the same
 * one. '?' is something that is not a figure.
 */
export function readGlyph(views: Float32Array[]): { char: string; sure: number } {
  const pair = (readers ??= [unpack(real), unpack(drawn)]);
  const seen = views.flatMap((v) => pair.map((r) => shares(v, r)));
  const mean = seen[0].map((_, k) => seen.reduce((t, s) => t + s[k], 0) / seen.length);
  const junk = DIGIT_CLASSES.indexOf('?');
  let best = mean.indexOf(Math.max(...mean));
  // Half a doubt that it is a figure at all: say which one it looks like, unsure.
  if (best === junk && mean[best] < 0.6) {
    best = 0;
    for (let k = 1; k < O; k++) if (k !== junk && mean[k] > mean[best]) best = k;
  }
  return { char: DIGIT_CLASSES[best], sure: mean[best] };
}
