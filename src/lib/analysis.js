// В ссылке используются внутренние ключи карточек, в том числе для образцов б/н.
export function readPair(search, byId) {
  const values = (new URLSearchParams(search).get('compare') ?? '').split(',');
  const known = (value) => /^\d+$/.test(value) && byId.has(Number(value)) ? Number(value) : null;
  const a = known(values[0]);
  const b = known(values[1]);
  return [a, b === a ? null : b];
}

// Точность определяется по измерениям из samples.json, до четырёх знаков по Р20 и Р23.
const digits = (n) => (String(n).split('.')[1] ?? '').length;
const scaleFor = (values) => 10 ** values.reduce((n, v) => Math.max(n, digits(v)), 0);

// Вычитаем в целых единицах последнего знака исходных чисел.
// Точность поля из справочника может быть ниже точности конкретного измерения.
export function difference(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const scale = scaleFor([a, b]);
  return (Math.round(b * scale) - Math.round(a * scale)) / scale;
}

// До восьми разных значений показываем каждое. Для остальных строим равные
// полуоткрытые интервалы, округляя шаг вверх до одной значащей цифры.
function distribution(values, scale) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  if (counts.size <= 8) return [...counts].map(([value, count]) => ({ from: value / scale, count }));

  const target = (values.at(-1) - values[0]) / 8;
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = Math.ceil(target / unit) * unit;
  const start = Math.floor(values[0] / step) * step;
  const length = Math.floor((values.at(-1) - start) / step) + 1;
  const bins = Array.from({ length }, (_, i) => ({
    from: (start + i * step) / scale, to: (start + (i + 1) * step) / scale, count: 0,
  }));
  for (const value of values) bins[Math.floor((value - start) / step)].count++;
  return bins;
}

export function summarize(measurements) {
  const numbers = measurements.filter(Number.isFinite);
  const count = numbers.length;
  const missing = measurements.length - count;
  if (!count) return { count, missing, min: null, max: null, median: null, bins: [] };
  const scale = scaleFor(numbers);
  const values = numbers.map((n) => Math.round(n * scale)).sort((a, b) => a - b);
  const middle = Math.floor(count / 2);
  const median = count % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { count, missing, min: values[0] / scale, max: values.at(-1) / scale,
    median: median / scale, bins: distribution(values, scale) };
}

// Группы не пересекаются. Купаж остаётся отдельным составом, в том числе
// если он попал в выборку через один из сортов.
export const GROUPS = {
  year: 'Год урожая',
  variety: 'Сортовой состав',
  district: 'Район (АВВР)',
};

export function summarizeGroups(rows, metric, groupBy) {
  const groups = new Map();
  for (const sample of rows) {
    let label;
    if (groupBy === 'variety') {
      label = sample.varieties.length ? [...sample.varieties].sort((a, b) => a.localeCompare(b, 'ru')).join(' + ')
        : sample.blend ? 'Купаж, состав неизвестен' : 'Сорт не указан';
    } else {
      label = String(sample[groupBy === 'year' ? 'harvestYear' : 'wineDistrict'] || 'Не указан');
    }
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(sample[metric]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'ru', { numeric: true }))
    .map(([label, values]) => ({ label, ...summarize(values) }));
}

function pearson(x, y) {
  const mean = (v) => v.reduce((sum, n) => sum + n, 0) / v.length;
  const mx = mean(x);
  const my = mean(y);
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  return Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
}

// Равные измерения получают средний ранг занимаемых позиций.
function ranks(values) {
  const sorted = values.map((value, i) => ({ value, i })).sort((a, b) => a.value - b.value);
  const result = [];
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && sorted[end].value === sorted[i].value) end++;
    const rank = (i + 1 + end) / 2;
    for (; i < end; i++) result[sorted[i].i] = rank;
  }
  return result;
}

export function correlate(rows, xKey, yKey) {
  const pairs = rows.filter((s) => Number.isFinite(s[xKey]) && Number.isFinite(s[yKey]));
  const x = pairs.map((s) => s[xKey]);
  const y = pairs.map((s) => s[yKey]);
  let reason = '';
  if (pairs.length < 3) reason = 'Для расчёта на сайте нужно хотя бы три полные пары.';
  else if (x.every((v) => v === x[0]) || y.every((v) => v === y[0])) {
    reason = 'Корреляция не определена, поскольку один из показателей не меняется.';
  }
  return {
    pairs, reason,
    r: reason ? null : pearson(x, y),
    rho: reason ? null : pearson(ranks(x), ranks(y)),
  };
}
