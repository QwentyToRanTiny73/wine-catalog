// Отдельное представление аналитического блока. Список полей берётся из метаданных лаборатории.
import { el } from '../lib/dom.js';
import { formatNumber, isEmpty, sampleNumber, varietyLabel } from '../lib/format.js';
import { sortSamples } from '../lib/query.js';
import { difference, readPair } from '../lib/analysis.js';

const $ = (selector) => document.querySelector(selector);
const sides = ['А', 'Б'];

function optionLabel(s) {
  const label = [s.labNumber == null ? 'б/н' : '№ ' + sampleNumber(s), varietyLabel(s), s.harvestYear];
  // У нескольких образцов б/н совпадают и сорт, и год. Не выдаём внутренний ключ за номер.
  if (s.labNumber == null) {
    if (s.name) label.push(s.name);
    if (!isEmpty(s.alcohol)) label.push(formatNumber(s.alcohol) + ' % об.');
    if (!isEmpty(s.ph)) label.push('pH ' + formatNumber(s.ph));
  }
  return label.join(' · ');
}

function cell(value, delta = false) {
  const td = el('td', { role: 'cell', class: 'mono' });
  if (isEmpty(value)) {
    td.append(el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'visually-hidden' }, 'нет данных'));
  } else {
    td.textContent = (delta && value > 0 ? '+' : '') + formatNumber(value);
  }
  return td;
}

export function initComparison({ byId, metrics, notes, syncUrl }) {
  const panel = $('#comparison');
  const selects = [$('#pair-a'), $('#pair-b')];
  const meta = [$('#pair-meta-a'), $('#pair-meta-b')];
  const pairedOnly = $('#paired-only');
  const pair = readPair(location.search, byId);

  function renderRows(a, b) {
    const rows = [];
    let count = 0;
    let section;
    for (const field of metrics) {
      const first = a[field.key];
      const second = b[field.key];
      const delta = difference(first, second);
      if (delta !== null) count++;
      else if (pairedOnly.checked) continue;
      if (field.section !== section) {
        section = field.section;
        rows.push(el('tr', { class: 'pair-section', role: 'row' },
          el('th', { colspan: 4, role: 'rowheader' }, section)));
      }
      const label = el('th', { scope: 'row', role: 'rowheader' }, field.label);
      if (field.unit) label.append(el('span', { class: 'unit' }, ' · ' + field.unit));
      for (const [i, sample] of [a, b].entries()) {
        for (const note of notes[sample.labNumber] ?? []) {
          if (note.field === field.key) label.append(el('span', { class: 'note' }, sides[i] + ' · ' + note.text));
        }
      }
      rows.push(el('tr', { role: 'row', 'data-metric': field.key }, label, cell(first), cell(second), cell(delta, true)));
    }
    $('#pair-head-a').textContent = 'А · ' + sampleNumber(a);
    $('#pair-head-b').textContent = 'Б · ' + sampleNumber(b);
    $('#pair-rows').replaceChildren(...rows);
    $('#pair-status').textContent = `Показатели с данными у обоих образцов: ${count} из ${metrics.length}`;
  }

  function render() {
    const [a, b] = pair.map((id) => byId.get(id));
    const ready = Boolean(a && b);
    $('#pair-count').textContent = a || b ? (ready ? '2/2' : '1/2') : '';
    $('#pair-swap').disabled = pairedOnly.disabled = !ready;
    $('#pair-clear').disabled = !a && !b;
    $('#pair-output').hidden = !ready;
    selects.forEach((select, i) => {
      select.value = pair[i] ?? '';
      for (const option of select.options) option.disabled = Number(option.value) === pair[1 - i];
      const sample = byId.get(pair[i]);
      meta[i].textContent = sample
        ? [sample.name, sample.color, sample.productType, sample.wineDistrict].filter(Boolean).join(' · ')
        : '';
    });
    if (ready) renderRows(a, b);
    else {
      $('#pair-rows').replaceChildren();
      $('#pair-status').textContent = 'Выберите два разных образца из списка или добавьте их из карточек. Фильтры базы не меняют выбранную пару.';
    }
  }

  function prepare() {
    if (selects[0].options.length) return;
    const samples = sortSamples([...byId.values()], 'id', 'asc');
    for (const select of selects) {
      select.append(new Option('Выберите образец', ''), ...samples.map((s) => new Option(optionLabel(s), s.id)));
    }
    render();
  }

  function refresh() {
    render();
    syncUrl();
  }

  panel.addEventListener('toggle', prepare);
  selects.forEach((select, i) => select.addEventListener('change', () => {
    pair[i] = select.value ? Number(select.value) : null;
    refresh();
  }));
  pairedOnly.addEventListener('change', render);
  $('#pair-swap').addEventListener('click', () => {
    pair.reverse();
    refresh();
  });
  $('#pair-clear').addEventListener('click', () => {
    pair.fill(null);
    pairedOnly.checked = false;
    refresh();
    selects[0].focus();
  });
  if (pair.some(Boolean)) {
    panel.open = true;
    prepare();
  }

  return {
    query() { return pair.some(Boolean) ? pair.join(',') : ''; },
    actionLabel(id) {
      if (pair.includes(id)) return 'К сравнению';
      return pair.includes(null) ? 'В сравнение' : 'Заменить образец Б';
    },
    add(id) {
      prepare();
      if (!pair.includes(id)) pair[pair[0] === null ? 0 : 1] = id;
      panel.open = true;
      refresh();
      const next = pair.indexOf(null);
      const target = next === -1 ? panel.querySelector('summary') : selects[next];
      target.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'start' });
    },
  };
}
