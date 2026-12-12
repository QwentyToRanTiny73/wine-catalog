import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { correlate, difference, readPair, summarize, summarizeGroups } from '../src/lib/analysis.js';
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

test('сравнение групп не дублирует купажи и сохраняет пропуски', () => {
  const rows = [
    { varieties: ['А', 'Б'], harvestYear: 2020, ph: 3.2 },
    { varieties: ['Б', 'А'], harvestYear: 2019, ph: 3.4 },
    { varieties: [], harvestYear: 2019, wineDistrict: 'Юг' },
  ];
  const byVariety = summarizeGroups(rows, 'ph', 'variety');
  assert.equal(byVariety.length, 2);
  assert.equal(byVariety.find((g) => g.label === 'А + Б').median, 3.3);
  assert.deepEqual(rows[1].varieties, ['Б', 'А']);
  const years = summarizeGroups(rows, 'ph', 'year');
  assert.deepEqual(years.map((g) => [g.label, g.count, g.missing]), [['2019', 1, 1], ['2020', 1, 0]]);
  assert.equal(summarizeGroups(rows, 'ph', 'district').find((g) => g.label === 'Юг').median, null);
});

test('Пирсон и Спирмен используют только полные пары и сохраняют нулевые значения', () => {
  const result = correlate([{ x: 0, y: 3 }, { x: 2, y: 1 }, { x: 3, y: 0 }, { x: null, y: 4 }, { x: 4 }], 'x', 'y');
  assert.equal(result.pairs.length, 3);
  assert.equal(result.r, -1);
  assert.equal(result.rho, -1);
});

test('средние ранги Спирмена при совпадениях, отличия от Пирсона', () => {
  const result = correlate([{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 4 }], 'x', 'y');
  assert.ok(Math.abs(result.rho - Math.sqrt(0.9)) < 1e-12);
  assert.ok(Math.abs(result.r - 5.5 / Math.sqrt(33.75)) < 1e-12);
});

test('корреляция без достаточного числа пар или вариации не выдаёт ложный ноль', () => {
  for (const xs of [[], [0], [1, 2], [0.1, 0.1, 0.1]]) {
    const result = correlate(xs.map((x, y) => ({ x, y })), 'x', 'y');
    assert.ok(result.reason);
    assert.equal(result.r, null);
    assert.equal(result.rho, null);
  }
});
