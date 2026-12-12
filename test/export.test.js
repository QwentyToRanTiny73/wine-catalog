import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSheets } from '../src/lib/export.js';
import { DEFAULT_STATE } from '../src/lib/query.js';
import { BLOCKS } from '../src/lib/domain.js';

const { samples, fields, source } = JSON.parse(readFileSync(new URL('../src/data/samples.json', import.meta.url)));
const metrics = fields.filter((f) => f.block === BLOCKS.analytic);
const options = { fields, metrics, source, notes: {}, state: DEFAULT_STATE, time: new Date(0) };

test('книга сохраняет порядок строк и полей, числа, текст и пустые клетки', () => {
  const rows = [...samples].reverse();
  const [data, stats, config] = makeSheets({ ...options, rows, view: {} });
  assert.equal(data.data.length, rows.length + 1);
  assert.equal(stats.data.length, metrics.length + 1);
  assert.equal(config.sheet, 'Параметры');
  for (const [i, row] of rows.entries()) {
    const values = data.data[i + 1].map((c) => c?.value ?? null);
    assert.deepEqual(values, [row.labNumber ?? null, ...fields.map((f) => row[f.key] ?? null)]);
  }
});

test('запрос и название записываются строками, а не формулами', () => {
  const q = '=1+2';
  const [data, , config] = makeSheets({ ...options, rows: [{ name: q }], state: { ...DEFAULT_STATE, q }, view: {} });
  assert.equal(data.data[1].find((c) => c?.value === q).type, String);
  assert.equal(config.data.find(([key]) => key.value === 'Поиск')[1].type, String);
});

test('группы и полные пары выгружаются только по текущему отбору', () => {
  const rows = samples.slice(0, 5);
  const groups = makeSheets({ ...options, rows, view: { metric: 'ph', group: 'year' } })[2];
  assert.equal(groups.sheet, 'Группы');
  assert.equal(groups.data.slice(1).reduce((sum, row) => sum + row[2].value + row[3].value, 0), rows.length);
  const pairs = makeSheets({ ...options, rows, view: { metric: 'ph', y: 'sodium' } })[2];
  assert.equal(pairs.sheet, 'Пары');
  assert.equal(pairs.data.length - 1, rows.filter((s) => Number.isFinite(s.ph) && Number.isFinite(s.sodium)).length);
});
