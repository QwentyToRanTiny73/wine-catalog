import { el } from '../lib/dom.js';
import { formatNumber, sampleTitle, varietyLabel } from '../lib/format.js';
import { GROUPS } from '../lib/analysis.js';

const number = (n) => n === null ? '—' : formatNumber(n);
const position = (n, min, max) => min === max ? 50 : 100 * (n - min) / (max - min);

export function renderGroups(root, groups, groupBy, field) {
  const valid = groups.filter((g) => g.count);
  const low = Math.min(...valid.map((g) => g.min));
  const high = Math.max(...valid.map((g) => g.max));
  const header = [GROUPS[groupBy], 'С данными / всего', 'Минимум', 'Медиана', 'Максимум', 'Диапазон и медиана'];
  const body = el('tbody', { role: 'rowgroup' });
  for (const g of groups) {
    const track = el('div', { class: 'range', 'aria-hidden': 'true' });
    if (g.count) {
      const percent = (n) => position(n, low, high);
      const line = el('span', { class: 'range-line' });
      line.style.left = percent(g.min) + '%';
      line.style.width = (percent(g.max) - percent(g.min)) + '%';
      const dot = el('span', { class: 'range-dot' });
      dot.style.left = percent(g.median) + '%';
      track.append(line, dot);
    }
    body.append(el('tr', { role: 'row' },
      el('th', { scope: 'row', role: 'rowheader' }, g.label),
      el('td', { role: 'cell', class: 'group-count' }, `${g.count} / ${g.count + g.missing}`),
      ...[g.min, g.median, g.max].map((n, i) => el('td', { role: 'cell', class: 'mono', 'data-label': header[i + 2] }, number(n))),
      el('td', { role: 'cell' }, g.count ? track : 'Нет измерений')));
  }
  root.replaceChildren(
    el('p', { class: 'stats-guide' }, 'Линия показывает минимум и максимум, точка — медиану. Шкала общая для всех групп. ',
      groupBy === 'variety' ? 'Купажи выделены по полному составу. Каждый образец входит только в одну группу.' : ''),
    el('table', { class: 'groups-table', role: 'table' },
      el('caption', { class: 'visually-hidden' }, field),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' },
        ...header.map((label) => el('th', { scope: 'col', role: 'columnheader' }, label)))), body));
}

// На шкале показываем границы и середину. Постоянная координата проходит по центру.
function axis(values, type) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const scale = (value) => position(value, min, max);
  const labels = el('div', { class: 'plot-axis plot-axis--' + type });
  for (const value of min === max ? [min] : [min, (min + max) / 2, max]) {
    const tick = el('span', {}, formatNumber(Number(value.toFixed(5))));
    tick.style[type === 'x' ? 'left' : 'bottom'] = scale(value) + '%';
    labels.append(tick);
  }
  return { scale, labels };
}

function scatter(pairs, x, y, openSample) {
  const xAxis = axis(pairs.map((s) => s[x.key]), 'x');
  const yAxis = axis(pairs.map((s) => s[y.key]), 'y');
  const plot = el('div', { class: 'plot', 'aria-hidden': 'true' }, xAxis.labels, yAxis.labels);
  const chooser = el('select', { id: 'plot-sample' });
  const pointInfo = el('p', { class: 'point-info' });
  const open = el('button', { type: 'button', class: 'button button--ghost' }, 'Открыть карточку');
  const dots = pairs.map((s, i) => {
    const dot = el('span', { class: 'plot-dot' });
    dot.style.left = xAxis.scale(s[x.key]) + '%';
    dot.style.bottom = yAxis.scale(s[y.key]) + '%';
    const name = [sampleTitle(s), varietyLabel(s), s.harvestYear, s.name].filter(Boolean).join(' · ');
    dot.title = `${name} (X = ${number(s[x.key])}, Y = ${number(s[y.key])})`;
    chooser.append(new Option(s.labNumber == null ? dot.title : name, i));
    plot.append(dot);
    return dot;
  });

  let active;
  function select(index) {
    if (index === active) return;
    dots[active]?.classList.remove('is-selected');
    active = index;
    dots[active].classList.add('is-selected');
    chooser.selectedIndex = active;
    const s = pairs[index];
    const value = (f) => [number(s[f.key]), f.unit].filter(Boolean).join(' ');
    pointInfo.textContent = `X = ${value(x)} · Y = ${value(y)}`;
  }

  // Крупная область попадания для пальца. Совпадающие точки доступны через список.
  function nearest(event) {
    const direct = dots.indexOf(event.target);
    if (direct !== -1) return select(direct);
    const rect = plot.getBoundingClientRect();
    let distance = 24;
    let index = active;
    dots.forEach((dot, i) => {
      const dx = event.clientX - rect.left - parseFloat(dot.style.left) * rect.width / 100;
      const dy = rect.bottom - event.clientY - parseFloat(dot.style.bottom) * rect.height / 100;
      const d = Math.hypot(dx, dy);
      if (d < distance) { distance = d; index = i; }
    });
    select(index);
  }
  plot.addEventListener('click', nearest);
  chooser.addEventListener('change', () => select(chooser.selectedIndex));
  open.addEventListener('click', () => openSample(pairs[active].id, open));
  select(0);
  return el('div', { class: 'scatter' },
    el('div', { class: 'plot-frame' }, el('div', {}, 'Y · ' + y.label + (y.unit ? ', ' + y.unit : '')), plot,
      el('div', { class: 'plot-x' }, 'X · ' + x.label + (x.unit ? ', ' + x.unit : ''))),
    el('div', { class: 'point-picker' },
      el('label', { for: 'plot-sample' }, 'Образец на графике'), chooser, pointInfo, open,
      el('p', { class: 'stats-guide' }, 'Выберите точку или образец из списка. Если значения совпадают, несколько образцов могут занимать одну точку.')));
}

export function renderCorrelation(root, result, x, y, openSample) {
  const { pairs, reason, r, rho } = result;
  const badge = (label, score) => el('div', {}, el('dt', {}, label), el('dd', { class: 'mono' }, formatNumber(Number(score.toFixed(3)))));
  root.replaceChildren(reason ? el('p', { class: 'stats-guide' }, reason) :
    el('dl', { class: 'stats-values' }, badge('Пирсон · r', r), badge('Спирмен · ρ', rho)));
  if (pairs.length) root.append(scatter(pairs, x, y, openSample));
  root.append(el('p', { class: 'stats-guide' }, 'Пирсон оценивает линейную связь, Спирмен — монотонную связь по рангам. ',
    'Показаны только полные пары. При малом числе наблюдений коэффициенты неустойчивы. Корреляция не доказывает причинность.'));
}
