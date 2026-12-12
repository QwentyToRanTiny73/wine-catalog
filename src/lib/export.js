// Модуль загружается по запросу. Строки пользователя и лаборатории всегда текстовые,
// формул и внешних связей в книге нет. Пропущенные измерения — пустые ячейки.
import writeExcelFile from 'write-excel-file/browser';
import { GROUPS, correlate, summarize, summarizeGroups } from './analysis.js';
import { COLUMNS } from './columns.js';

function cell(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return { type: Number, value };
  return { type: String, value: String(value), wrap: true };
}

function sheet(name, titles, widths, rows) {
  const header = titles.map((value) => ({
    ...cell(value), backgroundColor: '#7A2236', color: '#FFFFFF', fontWeight: 'bold', height: 45, alignVertical: 'center',
  }));
  return {
    sheet: name, data: [header, ...rows.map((row) => row.map(cell))],
    columns: widths.map((width) => ({ width })), stickyRowsCount: 1, stickyColumnsCount: 1,
  };
}

const titles = ['Измерений', 'Пропусков', 'Минимум', 'Медиана', 'Максимум'];
const summary = (s) => [s.count, s.missing, s.min, s.median, s.max];
const label = (f) => [f.label, f.unit].filter(Boolean).join(', ');

export function makeSheets({ rows, fields, metrics, notes, source, state, view, time }) {
  const columns = [{ key: 'labNumber', label: 'Номер образца' }, ...fields];
  const samples = sheet('Образцы', columns.map(label),
    columns.map((field) => field.type === 'number' ? 23 : field.type === 'int' || field.key === 'labNumber' ? 16 : 33),
    rows.map((s) => columns.map((f) => s[f.key])));
  const stats = sheet('Статистика', ['Показатель', 'Единица', ...titles], [42, 18, 16, 16, 16, 16, 16],
    metrics.map((f) => [f.label, f.unit, ...summary(summarize(rows.map((s) => s[f.key])))]));
  const result = [samples, stats];
  const x = metrics.find((f) => f.key === view.metric);
  const y = metrics.find((f) => f.key === view.y);
  const info = [
    ['Дата экспорта (UTC)', time.toISOString()], ['Файл лаборатории', source.file], ['Лист', source.sheet],
    ['SHA-256 источника', source.sha256], ['Образцов в выборке', rows.length], ['Образцов в базе', source.rows],
    ['Поиск', state.q], ['Сорт', state.variety], ['Год урожая', state.year], ['Цвет', state.color],
    ['Тип продукции', state.type], ['Район (АВВР)', state.district],
    ['Сортировка', COLUMNS.find((c) => c.key === state.sort).label + (state.dir === 'desc' ? ' ↓' : ' ↑')],
    ['Расчёт', 'Пустые измерения исключены из расчётов. Нулевые значения учтены. При чётном числе измерений медиана равна среднему двух центральных значений.'],
  ];
  if (x) info.push(['Выбранный показатель', label(x)]);
  if (view.group) {
    const groups = summarizeGroups(rows, x.key, view.group);
    result.push(sheet('Группы', [GROUPS[view.group], 'Показатель', ...titles], [35, 44, 16, 16, 16, 16, 16],
      groups.map((g) => [g.label, label(x), ...summary(g)])));
    info.push(['Группировка', GROUPS[view.group]], ['Состав', 'Каждый образец включён в одну группу. Купажи учитываются по полному составу.']);
  }
  if (y) {
    const { pairs, r, rho, reason } = correlate(rows, x.key, y.key);
    info.push(['Показатель Y', label(y)], ['Полных пар', pairs.length], ['Исключено из корреляции', rows.length - pairs.length],
      ['Пирсон (r)', r], ['Спирмен (ρ)', rho], ['Корреляция', reason || 'Расчёт по полным парам. Совпадающим значениям присвоены средние ранги. Корреляция не доказывает причинность.']);
    result.push(sheet('Пары', ['Строка листа «Образцы»', 'Номер образца', label(x), label(y)], [24, 18, 44, 44],
      pairs.map((s) => [rows.indexOf(s) + 2, s.labNumber, s[x.key], s[y.key]])));
  }
  for (const sample of rows) {
    for (const note of notes[sample.labNumber] ?? []) {
      info.push([`№ ${sample.labNumber} · ${fields.find((f) => f.key === note.field)?.label ?? note.field}`, note.text]);
    }
  }
  result.push(sheet('Параметры', ['Параметр', 'Значение'], [36, 82], info));
  return result;
}

export async function exportSelection(options) {
  const time = new Date();
  const sheets = makeSheets({ ...options, time });
  await writeExcelFile(sheets).toFile(`wine-catalog-${time.toISOString().slice(0, 10)}-${options.rows.length}.xlsx`);
}
