import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { difference, readPair, summarize } from '../src/lib/analysis.js';
import { BLOCKS } from '../src/lib/domain.js';

test('пара в ссылке: только разные образцы из базы, порядок А и Б сохраняется', () => {
  const known = new Set([1, 2, 100195]);
  assert.deepEqual(readPair('?compare=100195%2C1', known), [100195, 1]);
  assert.deepEqual(readPair('?compare=2,2', known), [2, null]);
  assert.deepEqual(readPair('?compare=1abc,2,1', known), [null, 2]);
  assert.deepEqual(readPair('?compare=,1', known), [null, 1]);
  assert.deepEqual(readPair('?compare=3,7', known), [null, null]);
});

test('Б − А с исходной точностью, без хвостов двоичной арифметики', () => {
  assert.equal(difference(1.01, 0.6), -0.41);
  assert.equal(difference(3.256, 3.401), 0.145);
  assert.equal(difference(4, 4.2825), 0.2825);
  assert.equal(difference(0, 0), 0);
  assert.equal(difference(undefined, 1), null);
  assert.equal(difference(1, null), null);
});

test('сводка: медиана при чётном и нечётном числе измерений, пропуски и нули', () => {
  const input = Object.freeze([1.2, null, 0, 0.1, 0.2, undefined]);
  const { count, missing, median, min, max } = summarize(input);
  assert.deepEqual({ count, missing, median, min, max }, { count: 4, missing: 2, median: 0.15, min: 0, max: 1.2 });
  assert.equal(summarize([4, 0, 1]).median, 1);
  assert.equal(summarize([1.11]).median, 1.11);
  assert.deepEqual(summarize([0, 0, null]).bins, [{ from: 0, count: 2 }]);
  assert.deepEqual(summarize([null, undefined]), { count: 0, missing: 2, median: null, min: null, max: null, bins: [] });
  assert.equal(summarize([]).median, null);
});

test('граница интервала принадлежит только следующему столбцу, включая максимум', () => {
  const { bins } = summarize([0, 0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]);
  assert.deepEqual(bins[3], { from: 0.3, to: 0.4, count: 2 });
  assert.deepEqual(bins.at(-1), { from: 0.8, to: 0.9, count: 1 });
});

test('для каждого показателя лаборатории распределение включает все измерения ровно один раз', () => {
  const data = JSON.parse(readFileSync(new URL('../src/data/samples.json', import.meta.url), 'utf8'));
  const fields = data.fields.filter((f) => f.block === BLOCKS.analytic);
  assert.ok(fields.length);
  for (const field of fields) {
    const { bins, count, median, min, max } = summarize(data.samples.map((s) => s[field.key]));
    assert.equal(count, field.filled, field.key);
    assert.ok(min <= median && median <= max, field.key);
    assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), count, field.key);
    for (const bin of bins) {
      const inBin = data.samples.filter((s) => {
        const x = s[field.key];
        return Number.isFinite(x) && (bin.to === undefined ? x === bin.from : x >= bin.from && x < bin.to);
      });
      assert.equal(bin.count, inBin.length, field.key);
    }
  }
});
