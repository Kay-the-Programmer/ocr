/**
 * Trains the small network that reads handwritten figures, and writes it to
 * src/services/digitModel.ts, or digitModelDrawn.ts without MNIST; the app uses both. The examples are drawn here from pen strokes
 * covering common ways of writing each digit, then bent, slanted, thickened
 * and damaged at random. With a folder holding the four MNIST files (.gz), half
 * the digits come from its 60,000 real ones instead. Never a customer's pages.
 *
 *   node scripts/train-digits.mjs [minutes=4] [MNIST folder] [file to write]
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const S = 28;
export const CLASSES = '0123456789x?'; // '?' is anything else

/* ---------- drawing ---------- */
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const arc = (cx, cy, rx, ry, a0, a1, n = 14) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
/** Nobody puts the pen in quite the same place twice. */
let shake = 0.04;
const near = (p) => p.map(([x, y]) => [x + rnd(-shake, shake), y + rnd(-shake, shake)]);
/** A smooth stroke through a few points. */
const curve = (...fixed) => {
  const p = near(fixed);
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]];
    for (let k = 0; k < 6; k++) {
      const t = k / 6;
      out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
    }
  }
  return [...out, p[p.length - 1]];
};
const line = (...p) => near(p);

// x to the right, y down, about 0..1. Each entry is a list of pen strokes.
const SHAPES = {
  0: () => {
    const start = rnd(-130, -40), rx = rnd(0.24, 0.48);
    const o = arc(0.5, 0.5, rx, 0.5, start, start + rnd(325, 395), 22);
    return Math.random() < 0.06 ? [o, line([0.75, 0.1], [0.25, 0.9])] : [o];
  },
  1: () => pick([
    () => [line([0.5, 0], [0.5 + rnd(-0.05, 0.05), 1])],
    () => [line([rnd(0.2, 0.36), rnd(0.12, 0.34)], [0.52, 0], [0.5, 1])],
    () => [line([rnd(0.2, 0.36), rnd(0.12, 0.34)], [0.52, 0], [0.5, 1]), line([rnd(0.12, 0.32), 1], [rnd(0.66, 0.92), 1])],
    () => [line([rnd(0.2, 0.36), rnd(0.12, 0.34)], [0.52, 0], [0.5, 1]), line([rnd(0.2, 0.4), 1], [rnd(0.6, 0.85), 0.99])],
    // a long flag and a wide foot, sometimes set a little off the stem
    () => [line([rnd(0.05, 0.3), rnd(0.15, 0.45)], [0.55, 0], [rnd(0.45, 0.55), 1]), line([rnd(-0.05, 0.25), rnd(0.95, 1.05)], [rnd(0.7, 1.1), rnd(0.93, 1.05)])],
  ])(),
  2: () => pick([
    () => [[...curve([0.12, rnd(0.15, 0.3)], [0.42, 0], [0.8, 0.2], [0.6, 0.55], [0.1, 1]), [rnd(0.8, 1), rnd(0.94, 1)]]],
    () => [curve([0.12, 0.22], [0.42, 0], [0.8, 0.2], [0.58, 0.6], [0.16, 0.95], [0.14, 0.8], [0.4, 0.86], [0.7, 1], [rnd(0.88, 1.05), 0.88])],
    () => [curve([0.2, 0.1], [0.5, 0], [0.82, 0.18], [0.55, 0.6], [0.05, 1], [0.35, 0.92], [0.95, 1])],
    () => [line([0.12, 0.05], [0.8, 0.03], [0.1, 0.98], [0.92, 0.97])],
  ])(),
  3: () => pick([
    () => [curve([0.15, rnd(0.05, 0.18)], [0.5, 0], [0.8, 0.2], [0.42, 0.46], [0.85, 0.72], [0.5, 1], [0.08, rnd(0.82, 0.95)])],
    () => [[[0.15, 0.02], [0.82, 0.02], ...curve([0.42, 0.42], [0.86, 0.68], [0.5, 1], [0.08, 0.88])]],
    () => [curve([0.18, 0.1], [0.55, 0], [0.75, 0.22], [0.38, 0.45], [0.35, 0.47], [0.8, 0.7], [0.45, 1], [0.05, 0.85])],
  ])(),
  4: () => pick([
    () => [line([rnd(0.2, 0.42), 0], [0.06, rnd(0.55, 0.7)], [0.95, rnd(0.55, 0.7)]), line([rnd(0.6, 0.78), rnd(0.02, 0.35)], [rnd(0.58, 0.72), 1])],
    () => [line([0.7, 0], [0.04, 0.68], [0.96, 0.68]), line([0.7, 0], [0.7, 1])],
    () => [curve([0.36, 0], [0.12, 0.5], [0.16, 0.64], [0.5, 0.62], [0.95, rnd(0.5, 0.66)]), line([rnd(0.62, 0.75), rnd(0.2, 0.42)], [rnd(0.42, 0.62), 1])],
    () => [curve([0.1, 0.05], [0.12, 0.42], [0.45, 0.52], [0.82, 0.4]), line([0.84, 0], [0.76, 1])],
    () => [line([0.4, 0], [0.05, 0.62], [1, 0.6]), line([0.62, 0.36], [0.58, 1])],
  ])(),
  5: () => pick([
    () => [curve([0.2, 0.04], [0.16, 0.42], [0.5, 0.36], [0.86, 0.66], [0.5, 1], [0.05, 0.9]), line([0.2, 0.04], [rnd(0.75, 0.98), rnd(0, 0.05)])],
    () => [[[0.88, 0], [0.24, 0.03], [0.18, 0.44], ...curve([0.18, 0.44], [0.55, 0.36], [0.86, 0.68], [0.48, 1], [0.05, 0.9])]],
    () => [curve([0.24, 0.1], [0.2, 0.45], [0.55, 0.42], [0.82, 0.7], [0.45, 1], [0.05, 0.92]), line([0.3, rnd(0, 0.08)], [0.95, rnd(0, 0.05)])],
    () => [curve([0.9, 0.02], [0.35, 0.05], [0.25, 0.4], [0.75, 0.55], [0.7, 0.92], [0.1, 0.95])],
  ])(),
  6: () => pick([
    () => [curve([0.72, 0], [0.3, 0.3], [0.12, 0.68], [0.45, 1], [0.84, 0.75], [0.55, 0.5], [0.16, 0.7])],
    () => [curve([0.55, 0], [0.18, 0.45], [0.2, 0.9], [0.6, 0.98], [0.78, 0.7], [0.45, 0.55], [0.16, 0.75])],
    () => [curve([0.85, 0.08], [0.5, 0.02], [0.15, 0.45], [0.2, 0.92], [0.65, 0.98], [0.82, 0.68], [0.5, 0.48], [0.14, 0.64])],
  ])(),
  7: () => pick([
    () => [line([0.1, 0.03], [0.88, 0.02], [rnd(0.25, 0.5), 1])],
    () => [line([0.1, 0.03], [0.88, 0.02], [rnd(0.3, 0.55), 1]), line([rnd(0.15, 0.35), rnd(0.42, 0.55)], [rnd(0.75, 1), rnd(0.4, 0.52)])],
    () => [curve([0.08, 0.16], [0.12, 0.03], [0.5, 0.06], [0.88, 0.02], [0.6, 0.45], [0.42, 1])],
    () => [line([0.06, rnd(0.14, 0.24)], [0.1, 0.02], [0.9, 0.02], [0.45, 1]), line([0.25, 0.5], [0.85, 0.48])],
  ])(),
  8: () => pick([
    () => [curve([0.75, 0.14], [0.45, 0], [0.2, 0.2], [0.5, 0.46], [0.84, 0.75], [0.48, 1], [0.12, 0.76], [0.5, 0.48], [0.8, 0.22], [0.7, 0.08])],
    () => [arc(0.5, 0.24, rnd(0.22, 0.32), 0.24, 0, 372), arc(0.5, 0.74, rnd(0.3, 0.42), 0.26, -90, 285)],
    () => [curve([0.9, 0.05], [0.5, 0.02], [0.2, 0.2], [0.55, 0.48], [0.8, 0.78], [0.42, 1], [0.12, 0.8], [0.5, 0.48], [0.95, rnd(0.05, 0.25)])],
    // an S that is closed with one stroke back up
    () => [curve([0.85, 0.12], [0.45, 0], [0.15, 0.2], [0.5, 0.45], [0.88, 0.72], [0.5, 1], [0.08, 0.9], [0.35, 0.62], [rnd(0.7, 0.95), rnd(0.12, 0.3)])],
    () => [curve([0.7, 0.2], [0.35, 0.02], [0.1, 0.22], [0.5, 0.46], [0.95, 0.75], [0.5, 1], [0.05, 0.85], [0.45, 0.5], [0.85, 0.25], [0.6, 0.02])],
  ])(),
  9: () => pick([
    () => [curve([0.82, 0.16], [0.45, 0], [0.14, 0.28], [0.42, 0.54], [0.82, 0.24], [0.8, 0.16]), line([0.83, 0.1], [rnd(0.65, 0.84), 1])],
    () => [curve([0.8, 0.14], [0.45, 0], [0.16, 0.28], [0.45, 0.52], [0.82, 0.22], [0.82, 0.62], [0.6, 1], [0.15, rnd(0.86, 0.98)])],
    () => [arc(0.46, 0.26, 0.34, 0.26, -20, 350), curve([0.8, 0.2], [0.78, 0.6], [rnd(0.4, 0.75), 1])],
  ])(),
  x: () => [line([0.08, rnd(0, 0.15)], [0.92, rnd(0.85, 1)]), line([0.92, rnd(0, 0.15)], [0.08, rnd(0.85, 1)])],
  '?': () => pick([
    // scribble, tick, slash, and letters that are no digit
    () => [Array.from({ length: 9 }, () => [rnd(), rnd()])],
    () => [curve(...Array.from({ length: 12 }, () => [rnd(), rnd()])), curve(...Array.from({ length: 6 }, () => [rnd(), rnd()]))],
    () => [line([0.05, 0.55], [0.35, 1], [0.95, 0])],
    () => [line([0.95, 0], [0.05, 1])],
    () => [line([0, 0.5], [1, 0.45])],
    () => [line([0, 1], [0.5, 0], [1, 1]), line([0.2, 0.6], [0.8, 0.6])],
    () => [line([0.1, 1], [0.1, 0], [0.9, 1], [0.9, 0])],
    () => [line([0, 1], [0.1, 0], [0.5, 0.7], [0.9, 0], [1, 1])],
    () => [line([0.1, 0], [0.1, 1]), line([0.9, 0], [0.1, 0.5], [0.9, 1])],
    () => [line([0.9, 0], [0.1, 0], [0.1, 1], [0.9, 1]), line([0.1, 0.5], [0.7, 0.5])],
    () => [line([0, 0], [1, 0]), line([0.5, 0], [0.5, 1])],
    () => [line([0.1, 0], [0.1, 1]), line([0.9, 0], [0.9, 1]), line([0.1, 0.5], [0.9, 0.5])],
    () => [curve([0.9, 0.15], [0.4, 0], [0.08, 0.5], [0.4, 1], [0.9, 0.85])],
  ])(),
};

/** One example, framed the way RuledCells.glyph frames a real one. */
export function example(cls) {
  shake = rnd(0.01, 0.075);
  const strokes = SHAPES[CLASSES[cls]]().map((s) => s.map((p) => [...p]));
  const aspect = rnd(0.45, 1.05), slant = rnd(-0.15, 0.5), turn = rnd(-0.16, 0.16), wob = rnd(0, 0.035);
  const [f1, f2, p1, p2] = [rnd(2, 7), rnd(2, 7), rnd(7), rnd(7)];
  for (const s of strokes) {
    const [jx, jy] = [rnd(-0.035, 0.035), rnd(-0.035, 0.035)];
    for (const p of s) {
      let x = p[0] - 0.5 + jx + wob * Math.sin(f1 * p[1] + p1);
      let y = p[1] - 0.5 + jy + wob * Math.sin(f2 * p[0] + p2);
      x = x * aspect - y * slant;
      [p[0], p[1]] = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    }
  }
  const pen = rnd(0.045, Math.random() < 0.15 ? 0.2 : 0.12);
  const N = 56;
  const pts = strokes.flat();
  const [x0, x1] = [Math.min(...pts.map((p) => p[0])) - pen / 2, Math.max(...pts.map((p) => p[0])) + pen / 2];
  const [y0, y1] = [Math.min(...pts.map((p) => p[1])) - pen / 2, Math.max(...pts.map((p) => p[1])) + pen / 2];
  const k = N / Math.max(x1 - x0, y1 - y0);
  const [gw, gh] = [Math.max(1, Math.ceil((x1 - x0) * k)), Math.max(1, Math.ceil((y1 - y0) * k))];
  const bmp = new Uint8Array(gw * gh);
  const r = (pen * k) / 2;
  for (const s of strokes) {
    for (let i = 0; i < s.length - 1; i++) {
      const [ax, ay, bx, by] = [(s[i][0] - x0) * k, (s[i][1] - y0) * k, (s[i + 1][0] - x0) * k, (s[i + 1][1] - y0) * k];
      const len = Math.max(1e-6, (bx - ax) ** 2 + (by - ay) ** 2);
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r)); y < Math.min(gh, Math.max(ay, by) + r + 1); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r)); x < Math.min(gw, Math.max(ax, bx) + r + 1); x++) {
          const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * (bx - ax) + (y + 0.5 - ay) * (by - ay)) / len));
          if ((ax + t * (bx - ax) - x - 0.5) ** 2 + (ay + t * (by - ay) - y - 0.5) ** 2 <= r * r) bmp[y * gw + x] = 1;
        }
      }
    }
  }
  return framed(bmp, gw, gh);
}

/** Damages a drawing at random and frames it the way the reader sees it. */
function framed(bmp, gw, gh) {
  // Damage a page does: a foot lost with the ruling line, a bit of line left on, faint spots.
  const flat = (fn) => { for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (fn(x, y)) bmp[y * gw + x] = 0; };
  if (Math.random() < 0.18) { const cut = gh * (1 - rnd(0.02, 0.1)); flat((x, y) => y > cut); }
  if (Math.random() < 0.15) { const at = rnd(0.7, 1) * gh, a = rnd(gw), b = a + rnd(gw * 0.6); for (let y = Math.floor(at); y < Math.min(gh, at + 5); y++) for (let x = Math.floor(a); x < Math.min(gw, b); x++) bmp[y * gw + x] = 1; }
  if (Math.random() < 0.15) { const [cx, cy, q] = [rnd(gw), rnd(gh), rnd(2, 6)]; flat((x, y) => (x - cx) ** 2 + (y - cy) ** 2 < q * q); }
  // Frame again: the damage may have changed the edges.
  let [a0, a1, b0, b1] = [gw, -1, gh, -1];
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (bmp[y * gw + x]) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); }
  const out = new Float32Array(S * S);
  if (a1 < 0) return out;
  const [bw, bh] = [a1 - a0 + 1, b1 - b0 + 1];
  const sc = 20 / Math.max(bw, bh), ox = (S - bw * sc) / 2 + rnd(-0.7, 0.7), oy = (S - bh * sc) / 2 + rnd(-0.7, 0.7);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let sum = 0;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const sx = Math.floor((x + (i + 0.5) / 3 - ox) / sc), sy = Math.floor((y + (j + 0.5) / 3 - oy) / sc);
      if (sx >= 0 && sy >= 0 && sx < bw && sy < bh) sum += bmp[(sy + b0) * gw + sx + a0];
    }
    out[y * S + x] = sum / 9;
  }
  return out;
}

/** The MNIST digits, by what they are. */
export function loadMnist(folder, set = 'train') {
  const open = (name) => gunzipSync(readFileSync(join(folder, name)));
  const images = open(`${set}-images-idx3-ubyte.gz`).subarray(16), labels = open(`${set}-labels-idx1-ubyte.gz`).subarray(8);
  const by = Array.from({ length: 10 }, () => []);
  labels.forEach((label, i) => by[label].push(images.subarray(i * 784, (i + 1) * 784)));
  return by;
}

/** MNIST's writers draw 1 as a bare stick; ours mostly give it a flag and a foot. */
const realShare = (label) => (label === 1 ? 0.15 : 0.5);

/** A real digit, enlarged, leaned and stretched, in a thinner or thicker pen. */
function realExample(image) {
  const N = 84, bmp = new Uint8Array(N * N);
  const turn = rnd(-0.16, 0.16), slant = rnd(-0.3, 0.3), wide = rnd(0.75, 1.25), level = rnd(50, 190);
  const wob = rnd(0, 0.7), [f1, f2, p1, p2] = [rnd(0.1, 0.35), rnd(0.1, 0.35), rnd(7), rnd(7)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [u, v] = [(x + 0.5 - N / 2) / 3 / wide, (y + 0.5 - N / 2) / 3];
    const a = u * Math.cos(turn) - v * Math.sin(turn), b = u * Math.sin(turn) + v * Math.cos(turn);
    const sx = a + b * slant + 13.5 + wob * Math.sin(f1 * b + p1), sy = b + 13.5 + wob * Math.sin(f2 * a + p2);
    const [ix, iy] = [Math.floor(sx), Math.floor(sy)];
    if (ix < 0 || iy < 0 || ix > 26 || iy > 26) continue;
    const [fx, fy, i] = [sx - ix, sy - iy, iy * 28 + ix];
    if ((image[i] * (1 - fx) + image[i + 1] * fx) * (1 - fy) + (image[i + 28] * (1 - fx) + image[i + 29] * fx) * fy > level) bmp[y * N + x] = 1;
  }
  return framed(bmp, N, N);
}

/* ---------- network: conv 5x5x8, pool, conv 5x5x20, pool, 64, classes ---------- */
const C1 = 8, C2 = 20, K = 5, A = 24, B = 12, D = 8, E = 4, F = C2 * E * E, H = 64, O = CLASSES.length;
const sizes = [C1 * K * K, C1, C2 * C1 * K * K, C2, H * F, H, O * H, O];
const total = sizes.reduce((a, b) => a + b);
const split = (buf) => { let o = 0; return sizes.map((n) => { const v = buf.subarray(o, o + n); o += n; return v; }); };

function network(params, grads) {
  const [w1, b1, w2, b2, w3, b3, w4, b4] = split(params);
  const g = grads && split(grads);
  const c1 = new Float32Array(C1 * A * A), p1 = new Float32Array(C1 * B * B), i1 = new Int32Array(C1 * B * B);
  const c2 = new Float32Array(C2 * D * D), p2 = new Float32Array(F), i2 = new Int32Array(F);
  const h = new Float32Array(H), o = new Float32Array(O), keep = new Float32Array(H).fill(1);
  const dh = new Float32Array(H), dp2 = new Float32Array(F), dp1 = new Float32Array(C1 * B * B);
  const pool = (src, n, side, dst, idx) => {
    const half = side / 2;
    for (let c = 0; c < n; c++) for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const base = c * side * side + 2 * y * side + 2 * x;
      let m = base;
      for (const q of [base + 1, base + side, base + side + 1]) if (src[q] > src[m]) m = q;
      const k = c * half * half + y * half + x;
      dst[k] = src[m]; idx[k] = m;
    }
  };
  const forward = (x, train) => {
    for (let c = 0; c < C1; c++) for (let y = 0; y < A; y++) for (let q = 0; q < A; q++) {
      let s = b1[c];
      for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) s += w1[c * 25 + j * K + i] * x[(y + j) * S + q + i];
      c1[c * A * A + y * A + q] = s > 0 ? s : 0;
    }
    pool(c1, C1, A, p1, i1);
    for (let c = 0; c < C2; c++) for (let y = 0; y < D; y++) for (let q = 0; q < D; q++) {
      let s = b2[c];
      for (let d = 0; d < C1; d++) for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) s += w2[(c * C1 + d) * 25 + j * K + i] * p1[d * B * B + (y + j) * B + q + i];
      c2[c * D * D + y * D + q] = s > 0 ? s : 0;
    }
    pool(c2, C2, D, p2, i2);
    for (let k = 0; k < H; k++) {
      let s = b3[k];
      for (let f = 0; f < F; f++) s += w3[k * F + f] * p2[f];
      keep[k] = train ? (Math.random() < 0.8 ? 1.25 : 0) : 1;
      h[k] = s > 0 ? s * keep[k] : 0;
    }
    let max = -Infinity;
    for (let k = 0; k < O; k++) { let s = b4[k]; for (let q = 0; q < H; q++) s += w4[k * H + q] * h[q]; o[k] = s; max = Math.max(max, s); }
    let z = 0;
    for (let k = 0; k < O; k++) z += o[k] = Math.exp(o[k] - max);
    for (let k = 0; k < O; k++) o[k] /= z;
    return o;
  };
  const backward = (x, label) => {
    const [gw1, gb1, gw2, gb2, gw3, gb3, gw4, gb4] = g;
    dh.fill(0); dp2.fill(0); dp1.fill(0);
    for (let k = 0; k < O; k++) {
      const e = o[k] - (k === label ? 0.95 + 0.05 / O : 0.05 / O);
      gb4[k] += e;
      for (let q = 0; q < H; q++) { gw4[k * H + q] += e * h[q]; dh[q] += e * w4[k * H + q]; }
    }
    for (let k = 0; k < H; k++) {
      if (h[k] <= 0) continue;
      const e = dh[k] * keep[k];
      gb3[k] += e;
      for (let f = 0; f < F; f++) { gw3[k * F + f] += e * p2[f]; dp2[f] += e * w3[k * F + f]; }
    }
    for (let f = 0; f < F; f++) {
      if (p2[f] <= 0 || dp2[f] === 0) continue;
      const m = i2[f], c = Math.floor(m / (D * D)), y = Math.floor((m % (D * D)) / D), q = m % D, e = dp2[f];
      gb2[c] += e;
      for (let d = 0; d < C1; d++) for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
        const a = (c * C1 + d) * 25 + j * K + i, b = d * B * B + (y + j) * B + q + i;
        gw2[a] += e * p1[b]; dp1[b] += e * w2[a];
      }
    }
    for (let f = 0; f < dp1.length; f++) {
      if (p1[f] <= 0 || dp1[f] === 0) continue;
      const m = i1[f], c = Math.floor(m / (A * A)), y = Math.floor((m % (A * A)) / A), q = m % A, e = dp1[f];
      gb1[c] += e;
      for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) gw1[c * 25 + j * K + i] += e * x[(y + j) * S + q + i];
    }
  };
  return { forward, backward };
}

if (!isMainThread) {
  const params = new Float32Array(workerData.params), grads = new Float32Array(workerData.grads);
  const net = network(params, grads);
  const real = workerData.mnist && loadMnist(workerData.mnist);
  parentPort.on('message', (n) => {
    grads.fill(0);
    let loss = 0;
    for (let i = 0; i < n; i++) {
      const label = Math.random() < 0.04 ? O - 1 : Math.random() < 0.06 ? 1 : Math.floor(Math.random() * (O - 1)), x = real && label < 10 && Math.random() < realShare(label) ? realExample(pick(real[label])) : example(label);
      loss -= Math.log(net.forward(x, true)[label] + 1e-9);
      net.backward(x, label);
    }
    parentPort.postMessage(loss / n);
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const minutes = Number(process.argv[2] ?? 4), mnist = process.argv[3];
  const n = Math.max(1, Math.min(6, cpus().length - 2)), per = 16;
  const shared = new SharedArrayBuffer(total * 4), params = new Float32Array(shared);
  const fan = [25, 0, C1 * 25, 0, F, 0, H, 0];
  split(params).forEach((v, i) => { if (fan[i]) for (let k = 0; k < v.length; k++) v[k] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()) * Math.sqrt(2 / fan[i]); });
  const workers = Array.from({ length: n }, () => {
    const g = new SharedArrayBuffer(total * 4);
    return { grads: new Float32Array(g), w: new Worker(new URL(import.meta.url), { workerData: { params: shared, grads: g, mnist } }) };
  });
  const m = new Float32Array(total), v = new Float32Array(total);
  const start = Date.now(), end = minutes * 60000;
  let t = 0, avg = 2.5;
  while (Date.now() - start < end) {
    t++;
    const losses = await Promise.all(workers.map(({ w }) => new Promise((ok) => { w.once('message', ok); w.postMessage(per); })));
    avg += (losses.reduce((a, b) => a + b) / n - avg) * 0.02;
    const done = (Date.now() - start) / end, lr = 0.0015 * Math.min(1, t / 100) * (0.02 + 0.98 * 0.5 * (1 + Math.cos(Math.PI * done)));
    for (let i = 0; i < total; i++) {
      let g = 0;
      for (const { grads } of workers) g += grads[i];
      g /= n * per;
      m[i] = 0.9 * m[i] + 0.1 * g;
      v[i] = 0.999 * v[i] + 0.001 * g * g;
      params[i] -= (lr * (m[i] / (1 - 0.9 ** t))) / (Math.sqrt(v[i] / (1 - 0.999 ** t)) + 1e-8);
    }
    if (t % 500 === 0) console.log(`${Math.round((Date.now() - start) / 1000)}s  ${t * n * per} examples  loss ${avg.toFixed(3)}`);
  }
  workers.forEach(({ w }) => w.terminate());

  // One byte a weight is plenty.
  const scales = [], bytes = new Int8Array(total);
  let off = 0;
  for (const part of split(params)) {
    const max = part.reduce((a, b) => Math.max(a, Math.abs(b)), 1e-9);
    scales.push(Number((max / 127).toPrecision(6)));
    part.forEach((p, i) => (bytes[off + i] = Math.round((p / max) * 127)));
    off += part.length;
  }
  const check = Float32Array.from(params);
  off = 0;
  sizes.forEach((s, i) => { for (let k = 0; k < s; k++) check[off + k] = bytes[off + k] * scales[i]; off += s; });
  const net = network(check);
  let right = 0;
  for (let i = 0; i < 6000; i++) { const c = i % O, p = net.forward(example(c)); right += p.indexOf(Math.max(...p)) === c; }
  console.log(`fresh drawn examples read correctly: ${((right / 6000) * 100).toFixed(1)}%`);
  writeFileSync(process.argv[4] ?? new URL(`../src/services/${mnist ? 'digitModel' : 'digitModelDrawn'}.ts`, import.meta.url),
    `// Written by scripts/train-digits.mjs. Do not edit.\nexport const DIGIT_CLASSES = '${CLASSES}';\nexport const DIGIT_SCALES = ${JSON.stringify(scales)};\nexport const DIGIT_WEIGHTS =\n  '${Buffer.from(bytes.buffer).toString('base64')}';\n`);
}
