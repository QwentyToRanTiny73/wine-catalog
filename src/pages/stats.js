import { el } from '../lib/dom.js';
import { formatNumber } from '../lib/format.js';
import { GROUPS, correlate, summarize, summarizeGroups } from '../lib/analysis.js';
import { renderGroups, renderCorrelation } from './charts.js';

const $ = (selector) => document.querySelector(selector);

function renderSummary(rows, key, label) {
  const values = $('#stats-values');
  const figure = $('#distribution');
  const bars = $('#distribution-bars');
  const { count, missing, min, median, max, bins } = summarize(rows.map((s) => s[key]));
  $('#stats-count').textContent = rows.length ? `Измерений: ${count} из ${rows.length} · пропусков: ${missing}` : 'По этим условиям нет образцов.';
  values.replaceChildren();
  figure.hidden = !count;
  if (!count) { bars.replaceChildren(); return; }
  for (const [title, value] of [['Минимум', min], ['Медиана', median], ['Максимум', max]]) {
    values.append(el('div', {}, el('dt', {}, title), el('dd', { class: 'mono' }, formatNumber(value))));
  }
  const peak = Math.max(...bins.map((bin) => bin.count));
  $('#distribution-title').textContent = 'Число образцов · ' + label;
  bars.replaceChildren(...bins.map((bin) => {
    const interval = bin.to === undefined ? formatNumber(bin.from) : `${formatNumber(bin.from)} ≤ x < ${formatNumber(bin.to)}`;
    const bar = el('span', { class: 'distribution__bar', 'aria-hidden': 'true' });
    bar.style.width = (100 * bin.count / peak) + '%';
    return el('li', {}, el('span', {}, interval), el('span', { class: 'distribution__track' }, bar), el('strong', {}, bin.count));
  }));
}

export function initStats(metrics, syncUrl, openSample) {
  const panel = $('#stats');
  const x = $('#stats-metric');
  const y = $('#stats-y');
  const group = $('#stats-group');
  const fields = new Map(metrics.map((f) => [f.key, f]));
  const params = new URLSearchParams(location.search);
  let rows = [];
  for (const field of metrics) {
    const label = [field.label, field.unit].filter(Boolean).join(', ');
    x.append(new Option(label, field.key));
    y.append(new Option(label, field.key));
  }
  for (const [key, label] of Object.entries(GROUPS)) group.append(new Option(label, key));
  if (fields.has(params.get('metric'))) {
    x.value = params.get('metric');
    panel.open = true;
  }
  if (fields.has(params.get('y')) && params.get('y') !== x.value) {
    y.value = params.get('y');
    $('#stats input[value="correlation"]').checked = true;
  } else if (Object.hasOwn(GROUPS, params.get('group'))) {
    group.value = params.get('group');
    $('#stats input[value="groups"]').checked = true;
  }

  function query() {
    if (!panel.open) return {};
    const mode = $('#stats input:checked').value;
    if (mode === 'correlation') return { metric: x.value, y: y.value };
    if (mode === 'groups') return { metric: x.value, group: group.value };
    return { metric: x.value };
  }

  function render() {
    if (!panel.open) return;
    if (y.value === x.value) y.value = x.value === 'ph' ? 'titratedAcidity' : 'ph';
    for (const option of y.options) option.disabled = option.value === x.value;
    const view = query();
    $('#metric-label').textContent = view.y ? 'Показатель X' : 'Показатель';
    $('#stats-summary').hidden = Boolean(view.group || view.y);
    $('#group-control').hidden = $('#stats-groups').hidden = !view.group;
    $('#y-control').hidden = $('#stats-correlation').hidden = !view.y;
    const label = x.selectedOptions[0].text;
    if (view.y) {
      const result = correlate(rows, x.value, y.value);
      $('#stats-count').textContent = `Полных пар: ${result.pairs.length} из ${rows.length} · исключено: ${rows.length - result.pairs.length}`;
      renderCorrelation($('#stats-correlation'), result, fields.get(x.value), fields.get(y.value), openSample);
    } else if (view.group) {
      const groups = summarizeGroups(rows, x.value, group.value);
      $('#stats-count').textContent = rows.length ? `Групп: ${groups.length} · образцов: ${rows.length}` : 'По этим условиям нет образцов.';
      renderGroups($('#stats-groups'), groups, group.value, label);
    } else {
      renderSummary(rows, x.value, label);
    }
  }

  function change() {
    render();
    syncUrl();
  }
  panel.addEventListener('toggle', change);
  for (const control of [x, y, group, $('.stats-modes')]) control.addEventListener('change', change);
  return { query, update(samples) { rows = samples; render(); } };
}
