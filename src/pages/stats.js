import { el } from '../lib/dom.js';
import { formatNumber } from '../lib/format.js';
import { summarize } from '../lib/analysis.js';

export function initStats(metrics, syncUrl) {
  const panel = document.querySelector('#stats');
  const select = document.querySelector('#stats-metric');
  const values = document.querySelector('#stats-values');
  const figure = document.querySelector('#distribution');
  const bars = document.querySelector('#distribution-bars');
  const metric = new URLSearchParams(location.search).get('metric');
  let rows = [];
  for (const field of metrics) {
    const label = [field.label, field.unit].filter(Boolean).join(', ');
    select.append(new Option(label, field.key));
    if (metric === field.key) {
      select.value = metric;
      panel.open = true;
    }
  }

  function render() {
    if (!panel.open) return;
    const key = select.value;
    const { count, missing, min, median, max, bins } = summarize(rows.map((s) => s[key]));
    const countLabel = document.querySelector('#stats-count');
    countLabel.textContent = rows.length ? `Измерений: ${count} из ${rows.length} · пропусков: ${missing}` : 'По этим условиям нет образцов.';
    values.replaceChildren();
    figure.hidden = !count;
    if (!count) { bars.replaceChildren(); return; }
    for (const [label, value] of [['Минимум', min], ['Медиана', median], ['Максимум', max]]) {
      values.append(el('div', {}, el('dt', {}, label), el('dd', { class: 'mono' }, formatNumber(value))));
    }
    const peak = Math.max(...bins.map((bin) => bin.count));
    document.querySelector('#distribution-title').textContent = 'Число образцов · ' + select.selectedOptions[0].text;
    bars.replaceChildren(...bins.map((bin) => {
      const label = bin.to === undefined ? formatNumber(bin.from) : `${formatNumber(bin.from)} ≤ x < ${formatNumber(bin.to)}`;
      const bar = el('span', { class: 'distribution__bar', 'aria-hidden': 'true' });
      bar.style.width = (100 * bin.count / peak) + '%';
      return el('li', {}, el('span', {}, label), el('span', { class: 'distribution__track' }, bar), el('strong', {}, bin.count));
    }));
  }

  function change() {
    render();
    syncUrl();
  }
  panel.addEventListener('toggle', change);
  select.addEventListener('change', change);
  return {
    metric: () => panel.open ? select.value : '',
    update(samples) { rows = samples; render(); },
  };
}
