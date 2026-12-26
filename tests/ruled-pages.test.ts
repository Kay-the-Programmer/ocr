import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGlyph } from '../src/services/DigitReader';
import { Blob, cellBlobs, characters, glyph, isDash } from '../src/services/RuledCells';
import { findGrids, flatten, GrayImage } from '../src/services/RuledGrid';
import { CLASSES, example } from '../scripts/train-digits.mjs';

/** A photographed page: sloping, bent lines, one side in shadow, a dark table behind it. */
function page(opts: { blot?: boolean } = {}) {
  const [width, height] = [1500, 1100];
  const data = new Uint8Array(width * height);
  const shade = (x: number) => 210 - (x / width) * 90;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = y < 40 || x > 1420 ? 14 : shade(x) + ((x * 7 + y * 13) % 9);
  const ink = (x: number, y: number) => {
    const [px, py] = [Math.round(x), Math.round(y)];
    if (px >= 0 && py >= 0 && px < width && py < height) data[py * width + px] = 35;
  };
  const row = (r: number, x: number) => 160 + r * 58 - (x - 100) * 0.07 + 26 * ((x - 750) / 650) ** 2;
  const col = (c: number, y: number) => 120 + c * 230 + (y - 160) * 0.05 * (c - 2);
  for (let r = 0; r <= 12; r++) for (let x = 120 - 20; x < 1300; x += 0.5) if (x > col(0, row(r, x)) && x < col(5, row(r, x))) for (let t = 0; t < 3; t++) ink(x, row(r, x) + t);
  for (let c = 0; c <= 5; c++) for (let y = 100; y < 1000; y += 0.5) { const x = col(c, y); if (y > row(0, x) && y < row(12, x)) for (let t = 0; t < 3; t++) ink(x + t, y); }
  if (opts.blot) for (let x = 860; x < 900; x++) for (let y = -14; y < 12; y++) ink(x, row(5, x) + y);
  return { image: { data, width, height } as GrayImage, row, col, ink };
}

test('a bent, sloping grid is followed line by line', () => {
  for (const blot of [false, true]) {
    const { image, row, col } = page({ blot });
    const grids = findGrids(image);
    assert.equal(grids.length, 1);
    const { corners } = grids[0];
    assert.deepEqual([corners.length - 1, corners[0].length - 1], [12, 5]);
    corners.forEach((line, r) => line.forEach((p, c) => {
      assert.ok(Math.abs(p.x - 1 - col(c, p.y)) < 4 && Math.abs(p.y - 1 - row(r, p.x)) < 4, `corner ${r},${c} blot ${blot}`);
    }));
  }
});

test('writing on a line stays in its own row, and the lines are gone', () => {
  const { image, row, ink } = page();
  // A "0" standing on the line under row 6, column 2, and hanging a little over it.
  const foot = row(7, 700) + 4;
  for (let a = 0; a < 360; a++) for (let t = 0; t < 4; t++) ink(700 + (13 - t) * Math.cos(a / 57.3), foot - 19 + (19 - t) * Math.sin(a / 57.3));
  const table = flatten(image, findGrids(image)[0], 1, 60);
  const cells = cellBlobs(table);
  const filled = cells.flatMap((r, i) => r.map((b, c) => [i, c, characters(b, 60).length]).filter((x) => x[2] > 0));
  assert.deepEqual(filled, [[6, 2, 1]]);
  const zero = characters(cells[6][2], 60)[0];
  assert.equal(isDash(zero, 60), false);
  assert.equal(readGlyph([glyph(zero, table.image.width)]).char, '0');
});

test('two tables with a shared outline are two tables', () => {
  const [width, height] = [1000, 900];
  const data = new Uint8Array(width * height).fill(235);
  const box = (top: number, rows: number, cols: number[]) => {
    for (let r = 0; r <= rows; r++) for (let x = cols[0]; x <= cols[cols.length - 1]; x++) for (let t = 0; t < 2; t++) data[(top + r * 50 + t) * width + x] = 30;
    for (const c of cols) for (let y = top; y <= top + rows * 50; y++) for (let t = 0; t < 2; t++) data[y * width + c + t] = 30;
  };
  box(80, 5, [60, 250, 450, 700, 940]);
  box(460, 6, [60, 320, 560, 940]);
  const sizes = findGrids({ data, width, height }).map((g) => [g.corners.length - 1, g.corners[0].length - 1]);
  assert.deepEqual(sizes, [[5, 4], [6, 3]]);
});

test('a page without a ruled table is left alone', () => {
  const image = { data: new Uint8Array(600 * 400).fill(220), width: 600, height: 400 };
  for (let x = 50; x < 550; x++) image.data[200 * 600 + x] = 20; // an underline
  assert.deepEqual(findGrids(image), []);
});

test('the digit reader reads fresh examples, and is unsure when wrong', () => {
  let right = 0;
  let sureAndWrong = 0;
  const n = 1100;
  for (let i = 0; i < n; i++) {
    const want = i % (CLASSES.length - 1);
    const r = readGlyph([example(want)]);
    if (r.char === CLASSES[want]) right++;
    else if (r.sure > 0.9) sureAndWrong++;
  }
  assert.ok(right / n > 0.93, `${right} of ${n}`);
  assert.ok(sureAndWrong / n < 0.01, `${sureAndWrong} sure but wrong`);
});

test('a broken stroke is one character, two digits are two', () => {
  const blob = (x0: number, y0: number, x1: number, y1: number): Blob => ({ x0, y0, x1, y1, pixels: [0] });
  assert.equal(characters([blob(10, 0, 30, 40), blob(12, -10, 32, -5)], 60).length, 1);
  assert.equal(characters([blob(10, 0, 30, 40), blob(34, 0, 54, 40), blob(60, 38, 63, 41)], 60).length, 2);
});
