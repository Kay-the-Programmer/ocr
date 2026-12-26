/**
 * Finds the ruled grid on a photographed page, where lines slope and bend with
 * the paper, and lays each table out flat. Plain arrays only: no canvas here.
 */

export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** A ruling line as a position for every step along it: y for each x, or x for each y. */
interface Curve {
  from: number;
  to: number;
  at: (p: number) => number;
}

export interface RuledGrid {
  /** corners[row line][column line] in image pixels */
  corners: { x: number; y: number }[][];
  rowLines: Curve[];
}

export interface FlatTable {
  image: GrayImage;
  /** Edges of the rows and columns in the flat image. */
  rows: number[];
  cols: number[];
}

/** Ink is what is darker than the paper around it, so shadow does not matter. */
export function inkMask(img: GrayImage, radius: number, ratio: number): Uint8Array {
  const { data, width: w, height: h } = img;
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row;
    }
  }
  // The table or floor behind the book is dark all over: nothing there is ink.
  const paper = integral[integral.length - 1] / (w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const mean =
        (integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0]) /
        ((x1 - x0) * (y1 - y0));
      if (mean > paper * 0.45 && data[y * w + x] < mean * (1 - ratio)) out[y * w + x] = 1;
    }
  }
  return out;
}

type Track = Float32Array; // NaN where the line was not seen

/** Follows thin strokes that run along the x axis of `ink`. */
function traceLines(ink: Uint8Array, w: number, h: number, minLength: number): Track[] {
  const thick = Math.max(6, Math.round(Math.max(w, h) / 260));
  const run = (x: number, y: number): [number, number] => {
    let a = y;
    let b = y;
    while (a > 0 && y - a <= thick && ink[(a - 1) * w + x]) a--;
    while (b < h - 1 && b - y <= thick && ink[(b + 1) * w + x]) b++;
    return [a, b];
  };
  /** Middle of the stroke nearest y, null for none, or 'blob' where writing or another line crosses. */
  const look = (x: number, y: number): number | 'blob' | null => {
    const mid = Math.round(y);
    for (const d of [0, 1, -1, 2, -2]) {
      const q = mid + d;
      if (q < 0 || q >= h || !ink[q * w + x]) continue;
      const [a, b] = run(x, q);
      return b - a + 1 > thick ? 'blob' : (a + b) / 2;
    }
    return null;
  };

  const maxGap = Math.max(12, Math.round(w / 110));
  const tracks: Track[] = [];
  const follow = (track: Track, x0: number, y0: number, dir: 1 | -1) => {
    let y = y0;
    let slope = 0;
    let missed = 0;
    let hits = 0;
    let misses = 0;
    let pending = 0;
    const back: number[] = [y0];
    for (let x = x0 + dir; x >= 0 && x < w; x += dir) {
      const guess = y + slope;
      const seen = look(x, guess);
      if (seen === null) {
        pending++;
        if (++missed > maxGap) break;
        y = guess;
      } else {
        misses += pending;
        pending = 0;
        missed = 0;
        if (seen === 'blob') y = guess;
        else {
          hits++;
          y = guess + (seen - guess) * 0.5;
          track[x] = seen;
        }
      }
      back.push(y);
      const span = Math.min(back.length - 1, 45);
      if (span >= 15) slope = (y - back[back.length - 1 - span]) / span;
      if (Math.abs(slope) > 0.4) break;
    }
    return { hits, misses };
  };

  const step = Math.max(10, Math.round(w / 60));
  for (let x = step; x < w - 1; x += step) {
    for (let y = 1; y < h - 1; y++) {
      if (!ink[y * w + x]) continue;
      const [a, b] = run(x, y);
      const mid = (a + b) / 2;
      y = b;
      if (b - a + 1 > thick) continue;
      if (tracks.some((t) => Math.abs(t[x] - mid) <= 3)) continue;
      const track = new Float32Array(w).fill(NaN);
      track[x] = mid;
      const r = follow(track, x, mid, 1);
      const l = follow(track, x, mid, -1);
      const hits = r.hits + l.hits;
      if (hits < minLength || hits / (hits + r.misses + l.misses) < 0.8) continue;
      tracks.push(track);
    }
  }
  return tracks;
}

const extent = (t: Track): [number, number] => {
  let a = 0;
  let b = t.length - 1;
  while (a < b && Number.isNaN(t[a])) a++;
  while (b > a && Number.isNaN(t[b])) b--;
  return [a, b];
};

/** Smooths a track and carries it on, straight, past both ends. */
function toCurve(track: Track): Curve {
  const [from, to] = extent(track);
  const xs: number[] = [];
  const ys: number[] = [];
  const win = Math.max(8, Math.round(track.length / 90));
  for (let c = from; c <= to; c += win) {
    // A line fitted to the neighbourhood: follows a bend, ignores a wobble.
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let x = Math.max(from, c - win * 2); x <= Math.min(to, c + win * 2); x++) {
      if (Number.isNaN(track[x])) continue;
      const d = x - c;
      n++; sx += d; sy += track[x]; sxx += d * d; sxy += d * track[x];
    }
    const den = n * sxx - sx * sx;
    if (n < 4 || den === 0) continue;
    const slope = (n * sxy - sx * sy) / den;
    xs.push(c);
    ys.push((sy - slope * sx) / n);
  }
  if (xs.length < 2) {
    const y = track[from];
    return { from, to, at: () => y };
  }
  const last = xs.length - 1;
  const reach = Math.max(1, Math.round(last * 0.2));
  const head = (ys[reach] - ys[0]) / (xs[reach] - xs[0]);
  const tail = (ys[last] - ys[last - reach]) / (xs[last] - xs[last - reach]);
  return {
    from,
    to,
    at: (p) => {
      if (p <= xs[0]) return ys[0] + (p - xs[0]) * head;
      if (p >= xs[last]) return ys[last] + (p - xs[last]) * tail;
      let i = 0;
      while (xs[i + 1] < p) i++;
      const t = (p - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + (ys[i + 1] - ys[i]) * t;
    },
  };
}

/** Joins pieces of one line that writing or a faint patch broke apart. */
function joinTracks(tracks: Track[], bridge: number): Curve[] {
  // A trace that began on writing and then found the line is the same line
  // again, with a crooked end: keep the longer of the two.
  const seen = (t: Track) => t.reduce((n, v) => n + (Number.isNaN(v) ? 0 : 1), 0);
  const kept: { track: Track; size: number }[] = [];
  for (const one of tracks.map((track) => ({ track, size: seen(track) })).sort((x, y) => y.size - x.size)) {
    const again = kept.some((k) => {
      let same = 0;
      for (let x = 0; x < one.track.length; x++) if (Math.abs(one.track[x] - k.track[x]) <= 3) same++;
      return same > one.size * 0.4;
    });
    if (!again) kept.push(one);
  }
  const list = kept.map(({ track }) => ({ track, curve: toCurve(track) }));
  for (let again = true; again; ) {
    again = false;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i].curve, list[j].curve];
        const lo = Math.max(a.from, b.from);
        const hi = Math.min(a.to, b.to);
        const gap = lo - hi;
        if (gap > list[i].track.length * bridge) continue;
        const points = gap >= 0 ? [hi, (lo + hi) / 2, lo] : [lo, (lo + hi) / 2, hi];
        const limit = gap > 0 ? 5 : 4;
        if (!points.every((p) => Math.abs(a.at(p) - b.at(p)) <= limit)) continue;
        const track = list[i].track.map((v, x) => (Number.isNaN(v) ? list[j].track[x] : v));
        list[i] = { track, curve: toCurve(track) };
        list.splice(j, 1);
        again = true;
        break outer;
      }
    }
  }
  return list.map((l) => l.curve);
}

function crossing(h: Curve, v: Curve): { x: number; y: number } {
  let y = (v.from + v.to) / 2;
  let x = v.at(y);
  for (let i = 0; i < 12; i++) {
    y = h.at(x);
    x = v.at(y);
  }
  return { x, y };
}

/**
 * Rows keep their share of the space between their neighbours all the way
 * across. Where one line leaves its place (a blot led it astray), put it back.
 */
function straightenOut(lines: Curve[], from: number, to: number, ink: Uint8Array, w: number, h: number): Curve[] {
  const out = [...lines];
  const step = Math.max(4, Math.round((to - from) / 120));
  const xs: number[] = [];
  for (let x = Math.ceil(from); x <= to; x += step) xs.push(x);
  const place = (i: number) => {
    const [above, line, below] = [out[i - 1], out[i], out[i + 1]];
    const share = xs.map((x) => (line.at(x) - above.at(x)) / Math.max(1, below.at(x) - above.at(x)));
    const usual = median(share);
    const off = share.map((s) => Math.abs(s - usual));
    return { usual, off, worst: Math.max(...off) };
  };
  // The worst first: a line beside a stray one only looks out of place.
  const left = new Set(out.map((_, i) => i).slice(1, -1));
  while (left.size > 0) {
    const [i, { usual, off, worst }] = [...left].map((k) => [k, place(k)] as const).reduce((a, b) => (b[1].worst > a[1].worst ? b : a));
    if (worst <= 0.12) break;
    left.delete(i);
    const [above, line, below] = [out[i - 1], out[i], out[i + 1]];
    const astray = off.map((s) => s > 0.12);
    if (astray.filter(Boolean).length > xs.length * 0.5) continue;
    const track = new Float32Array(w).fill(NaN);
    xs.forEach((x, k) => {
      const near = astray[k] || astray[k - 1] || astray[k + 1];
      for (let q = x; q < Math.min(w, x + step); q++) {
        if (q < 0) continue;
        const should = near ? above.at(q) + (below.at(q) - above.at(q)) * usual : line.at(q);
        track[q] = should;
        if (!near) continue;
        for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
          const y = Math.round(should) + d;
          if (y < 1 || y >= h - 1 || !ink[y * w + q]) continue;
          let [a, b] = [y, y];
          while (a > 0 && ink[(a - 1) * w + q]) a--;
          while (b < h - 1 && ink[(b + 1) * w + q]) b++;
          if (b - a < 6) track[q] = (a + b) / 2;
          break;
        }
      }
    });
    out[i] = toCurve(track);
  }
  return out;
}

/**
 * Tables stacked above one another share their outer edges and look like one.
 * Where the column lines stop between two rows, one ends and the next begins.
 */
function apart(rowLines: Curve[], colLines: Curve[], ink: Uint8Array, w: number, h: number): RuledGrid[] {
  const corners = rowLines.map((r) => colLines.map((c) => crossing(r, c)));
  const drawn = rowLines.slice(1).map((_, r) =>
    colLines.map((line, c) => {
      const [top, bottom] = [corners[r][c].y, corners[r + 1][c].y];
      let seen = 0;
      let all = 0;
      for (let y = Math.ceil(top + (bottom - top) * 0.15); y < bottom - (bottom - top) * 0.15; y++) {
        const x = Math.round(line.at(y));
        if (y < 0 || y >= h || x < 3 || x >= w - 3) continue;
        all++;
        if ([0, 1, -1, 2, -2, 3, -3].some((d) => ink[y * w + x + d])) seen++;
      }
      return all === 0 || seen >= all * 0.5;
    })
  );
  const open = drawn.map((r) => r.filter(Boolean).length < Math.max(3, colLines.length * 0.3));
  if (!open.some(Boolean)) return [{ rowLines, corners }];

  const out: RuledGrid[] = [];
  for (let r = 0; r < open.length; r++) {
    if (open[r]) continue;
    let end = r;
    while (end < open.length && !open[end]) end++;
    const cols = colLines.map((_, c) => c).filter((c) => drawn.slice(r, end).filter((d) => d[c]).length >= (end - r) * 0.5);
    if (end - r >= 2 && cols.length >= 3) {
      out.push({ rowLines: rowLines.slice(r, end + 1), corners: corners.slice(r, end + 1).map((row) => cols.map((c) => row[c])) });
    }
    r = end;
  }
  return out;
}

export function findGrids(img: GrayImage): RuledGrid[] {
  const { width: w, height: h } = img;
  const ink = inkMask(img, Math.max(8, Math.round(Math.max(w, h) / 110)), 0.1);
  const turned = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) turned[x * h + y] = ink[y * w + x];

  const across = joinTracks(traceLines(ink, w, h, w * 0.1), 0.3);
  // A long break in a column line is the space between two tables.
  const down = joinTracks(traceLines(turned, h, w, h * 0.08), 0.08);
  const slack = Math.max(w, h) * 0.012;
  const meets = across.map((a) =>
    down.map((d) => {
      const p = crossing(a, d);
      return p.x >= a.from - slack && p.x <= a.to + slack && p.y >= d.from - slack && p.y <= d.to + slack;
    })
  );

  // Lines that cross one another belong to the same table.
  const grids: RuledGrid[] = [];
  const usedA = new Set<number>();
  for (let s = 0; s < across.length; s++) {
    if (usedA.has(s)) continue;
    let as = new Set([s]);
    let ds = new Set<number>();
    for (let size = -1; size !== as.size + ds.size; ) {
      size = as.size + ds.size;
      for (const a of as) meets[a].forEach((m, d) => m && ds.add(d));
      for (const d of ds) meets.forEach((row, a) => row[d] && as.add(a));
    }
    as.forEach((a) => usedA.add(a));
    // Page edges and underlines cross little of the grid.
    for (let size = -1; size !== as.size + ds.size; ) {
      size = as.size + ds.size;
      as = new Set([...as].filter((a) => [...ds].filter((d) => meets[a][d]).length >= Math.max(2, ds.size * 0.5)));
      ds = new Set([...ds].filter((d) => [...as].filter((a) => meets[a][d]).length >= Math.max(2, as.size * 0.5)));
    }
    // A real line runs through most of the table, not just a cell or two.
    const longEnough = (set: Set<number>, lines: Curve[]) => {
      const span = median([...set].map((i) => lines[i].to - lines[i].from));
      return new Set([...set].filter((i) => lines[i].to - lines[i].from >= span * 0.5));
    };
    if (as.size > 0 && ds.size > 0) {
      as = longEnough(as, across);
      ds = longEnough(ds, down);
    }
    if (as.size < 3 || ds.size < 3) continue;

    const midX = [...ds].reduce((t, d) => t + down[d].at(h / 2), 0) / ds.size;
    const xs = [...ds].flatMap((d) => [down[d].at(down[d].from), down[d].at(down[d].to)]);
    const rowLines = straightenOut(
      [...as].map((a) => across[a]).sort((a, b) => a.at(midX) - b.at(midX)),
      Math.max(0, Math.min(...xs)),
      Math.min(w - 1, Math.max(...xs)),
      ink, w, h
    );
    const midY = rowLines[Math.floor(rowLines.length / 2)].at(midX);
    const colLines = [...ds].map((d) => down[d]).sort((a, b) => a.at(midY) - b.at(midY));
    grids.push(...apart(rowLines, colLines, ink, w, h));
  }
  return grids.sort((a, b) => a.corners[0][0].y - b.corners[0][0].y); // as they are read
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Copies a grid out of the photo with every row and column made straight. */
export function flatten(img: GrayImage, grid: RuledGrid, scale: number, rowHeight: number): FlatTable {
  const { corners } = grid;
  const nr = corners.length - 1;
  const nc = corners[0].length - 1;
  const heights = Array.from({ length: nr }, (_, r) => median(corners[r].map((p, c) => corners[r + 1][c].y - p.y)));
  const zoom = rowHeight / median(heights);
  const edges = (sizes: number[]) => sizes.reduce((e, s) => [...e, e[e.length - 1] + Math.max(4, Math.round(s * zoom))], [0]);
  const rows = edges(heights);
  const cols = edges(Array.from({ length: nc }, (_, c) => median(corners.map((r) => r[c + 1].x - r[c].x))));
  const width = cols[nc];
  const height = rows[nr];
  const out = new Uint8Array(width * height).fill(255);

  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const [tl, tr, bl, br] = [corners[r][c], corners[r][c + 1], corners[r + 1][c], corners[r + 1][c + 1]];
      for (let x = cols[c]; x < cols[c + 1]; x++) {
        const u = (x - cols[c]) / (cols[c + 1] - cols[c]);
        const xt = tl.x + (tr.x - tl.x) * u;
        const xb = bl.x + (br.x - bl.x) * u;
        const yt = grid.rowLines[r].at(xt);
        const yb = grid.rowLines[r + 1].at(xb);
        for (let y = rows[r]; y < rows[r + 1]; y++) {
          const v = (y - rows[r]) / (rows[r + 1] - rows[r]);
          const sx = (xt + (xb - xt) * v) * scale;
          const sy = (yt + (yb - yt) * v) * scale;
          const x0 = Math.floor(sx);
          const y0 = Math.floor(sy);
          if (x0 < 0 || y0 < 0 || x0 >= img.width - 1 || y0 >= img.height - 1) continue;
          const i = y0 * img.width + x0;
          const [fx, fy] = [sx - x0, sy - y0];
          out[y * width + x] =
            (img.data[i] * (1 - fx) + img.data[i + 1] * fx) * (1 - fy) +
            (img.data[i + img.width] * (1 - fx) + img.data[i + img.width + 1] * fx) * fy;
        }
      }
    }
  }
  return { image: { data: out, width, height }, rows, cols };
}
