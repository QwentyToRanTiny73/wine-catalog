// /aromaty/ — колесо ароматов: категории → группы → тона; сравнение до трёх сортов.
// Данные выводятся только через textContent; innerHTML — лишь для постоянных SVG-иконок.
import { el } from '../lib/dom.js';
import taxonomy from '../data/aroma/taxonomy.json';
import aroma from '../data/aroma/varieties.json';
import { WHEEL, MAX_COMPARE, layout, expandGroup, findTones, arcPath, textArc, radialLabel, polar, splitLabel, readAromaState, writeAromaState } from '../lib/wheel.js';
import { plural, capitalize } from '../lib/format.js';
import { pageUrl } from '../site/site.js';

const NS = 'http://www.w3.org/2000/svg';
const { categories, descriptors } = layout(taxonomy);
const groups = categories.flatMap((c) => c.groups);
const GROUP_BY_TONE = new Map(groups.flatMap((g) => g.descriptors.map((d) => [d.id, g])));
const BY_ID = new Map(descriptors.map((d) => [d.id, d]));
const PROFILES = aroma.varieties;            // сорт → { id тона → { intensity, evidence[] } }
const SOURCES = aroma.sources;
const VARIETIES = Object.keys(PROFILES);
const STATUS_CHECK = 'интернет, проверить';
const TONE_WORDS = ['тон', 'тона', 'тонов'];
const collator = new Intl.Collator('ru');
const shortCategory = (name) => name.split('—')[0].trim();

const $ = (sel) => document.querySelector(sel);
const box = $('#wheel-box');
const tip = $('#wheel-tip');
const detailsBody = $('#details-body');

const groupSelect = $('#wheel-group');
const search = $('#tone-search');
const results = $('#tone-results');
const state = readAromaState(window.location.search, VARIETIES, descriptors.map((d) => d.id));
// На телефоне сразу показываем одну группу. Прямая ссылка на тон имеет приоритет.
const requestedGroup = new URLSearchParams(location.search).get('g');
const compactView = window.matchMedia('(max-width: 44rem)');
const requested = groups.find((g) => g.id === requestedGroup);
let manualView = requestedGroup === 'all' || Boolean(requested);
let group = manualView ? requested ?? null : defaultGroup();
if (group && state.descriptor) group = GROUP_BY_TONE.get(state.descriptor);
let visibleTones = [];
let focusId;

function defaultGroup() {
  if (!compactView.matches) return null;
  const tone = state.descriptor ?? descriptors.find((d) => state.varieties.some((v) => PROFILES[v][d.id]))?.id;
  return GROUP_BY_TONE.get(tone) ?? groups[0];
}

// ── Помощники DOM ────────────────────────────────────────────────────────

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  return node;
}

// Состав профилей неизменен. Сортируем один раз, включая тона без источников.
const holders = new Map(descriptors.map(({ id }) => [id, VARIETIES.filter((v) => PROFILES[v][id])
  .sort((a, b) => PROFILES[b][id].intensity - PROFILES[a][id].intensity || collator.compare(a, b))]));
const seriesClass = (variety) => `series-${state.varieties.indexOf(variety) + 1}`;

/** Три точки интенсивности + текст «2 из 3». */
function meter(intensity) {
  const dots = el('span', { class: 'meter', 'aria-hidden': 'true' });
  for (let i = 1; i <= 3; i += 1) dots.append(el('span', { class: i <= intensity ? 'meter__dot is-on' : 'meter__dot' }));
  return el('span', { class: 'meter-wrap' }, dots, el('span', { class: 'meter__text' }, `${intensity} из 3`));
}

// ── Колесо: геометрия зависит от группы ───────────────────────────

const svg = svgEl('svg', {
  viewBox: `0 0 ${WHEEL.size} ${WHEEL.size}`, class: 'wheel__svg', role: 'group',
  'aria-labelledby': 'wheel-title', 'aria-describedby': 'wheel-help',
});
const bandsLayer = svgEl('g', { class: 'bands' });
const toneNodes = new Map();

function overviewLayers() {
  const [c0, c1] = WHEEL.rings.category;
  const [g0, g1] = WHEEL.rings.group;
  const defs = svgEl('defs');
  const catLayer = svgEl('g', { class: 'ring ring--category', 'aria-hidden': 'true' });
  const groupLayer = svgEl('g', { class: 'ring ring--group', 'aria-hidden': 'true' });

  for (const cat of categories) {
    catLayer.append(svgEl('path', { d: arcPath(c0, c1, cat.start, cat.end), class: `cat cat--${cat.id}` }));
    const pathId = `cat-arc-${cat.id}`;
    defs.append(svgEl('path', { id: pathId, d: textArc((c0 + c1) / 2, cat.start, cat.end) }));
    const label = svgEl('text', { class: 'cat__label', 'dominant-baseline': 'central' });
    label.append(svgEl('textPath', { href: `#${pathId}`, startOffset: '50%', 'text-anchor': 'middle' }, shortCategory(cat.name)));
    catLayer.append(label);

    for (const group of cat.groups) {
      groupLayer.append(svgEl('path', { d: arcPath(g0, g1, group.start, group.end), class: `group group--${cat.id}` }));
      groupLayer.append(radialText(group.name, (g0 + g1) / 2, (group.start + group.end) / 2, 12, 'group__label'));
    }
  }

  const center = svgEl('g', { class: 'center', 'aria-hidden': 'true' });
  center.append(svgEl('circle', { cx: WHEEL.center, cy: WHEEL.center, r: c0 - 4 }));
  center.append(svgEl('text', { x: WHEEL.center, y: WHEEL.center - 10, class: 'center__num', 'text-anchor': 'middle' }, String(descriptors.length)));
  center.append(svgEl('text', { x: WHEEL.center, y: WHEEL.center + 14, class: 'center__label', 'text-anchor': 'middle' }, 'тонов'));

  return [defs, catLayer, groupLayer, center];
}

// В крупном режиме горизонтальные подписи, одна группа занимает весь круг.
function groupCenter() {
  const center = svgEl('g', { class: 'center center--group', 'aria-hidden': 'true' });
  const c = WHEEL.center;
  center.append(svgEl('circle', { cx: c, cy: c, r: 111, class: `cat--${group.categoryId}` }));
  center.append(svgEl('text', { x: c, y: c - 6, 'text-anchor': 'middle' }, shortCategory(visibleTones[0].category)));
  const n = visibleTones.length;
  center.append(svgEl('text', { x: c, y: c + 32, 'text-anchor': 'middle' }, `${n} ${plural(n, TONE_WORDS)}`));
  return center;
}

function buildWheel() {
  visibleTones = group ? expandGroup(group) : descriptors;
  focusId = state.descriptor ?? visibleTones[0].id;
  groupSelect.value = group?.id ?? 'all';
  $('#wheel-title').textContent = group ? `Колесо ароматов, группа «${group.name}»` : 'Колесо ароматов: категории, группы и тона';
  const [inner, outer] = WHEEL.rings.descriptor;
  const startRadius = group ? WHEEL.rings.group[0] : inner;
  const toneLayer = svgEl('g', { class: 'ring ring--tone' });
  toneNodes.clear();
  for (const d of visibleTones) {
    const node = svgEl('g', { class: 'tone', role: 'button', tabindex: '-1', 'data-id': d.id });
    node.append(svgEl('path', { d: arcPath(startRadius, outer, d.start, d.end), class: 'tone__cell' }));
    const angle = (d.start + d.end) / 2;
    const label = group ? horizontalText(d.name, angle)
      : radialText(d.name, (inner + outer) / 2, angle, 15, 'tone__label');
    node.append(label);
    toneLayer.append(node);
    toneNodes.set(d.id, node);
  }
  svg.classList.toggle('is-expanded', Boolean(group));
  svg.replaceChildren(...(group ? [groupCenter()] : overviewLayers()), toneLayer, bandsLayer);
  updateWheel();
}

function horizontalText(name, angle) {
  const [x, y] = polar(224, angle);
  const lines = splitLabel(name, 10);
  const size = lines.some((line) => line.length > 10) ? 28 : 33;
  return labelLines(lines, x, y, { class: 'tone__label', 'font-size': size });
}

function radialText(text, r, angle, maxChars, cls) {
  const lines = splitLabel(text, maxChars);
  // Ближе к краю сектор шире, поэтому двухстрочные подписи смещены от центра.
  const shift = cls === 'tone__label' ? 13 : 7;
  const { x, y, rotate } = radialLabel(lines.length > 1 ? r + shift : r, angle);
  return labelLines(lines, x, y, { class: lines.length > 1 ? cls + ' two-lines' : cls, transform: `rotate(${rotate} ${x} ${y})` });
}

function labelLines(lines, x, y, attrs) {
  const node = svgEl('text', { x, y, ...attrs, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  // Пробел между строками сохраняет доступное имя составного тона.
  lines.forEach((line, i) => node.append(i ? ' ' : '', svgEl('tspan', { x, dy: lines.length === 1 ? 0 : i === 0 ? '-0.5em' : '1em' }, line)));
  return node;
}

// ── Колесо: то, что зависит от выбора ────────────────────────────────────

function toneLabel(d) {
  const parts = [`${capitalize(d.name)} (${d.group})`];
  if (state.varieties.length) {
    for (const v of state.varieties) parts.push(PROFILES[v][d.id] ? `${v}: ${PROFILES[v][d.id].intensity} из 3` : `${v}: не указан`);
  } else {
    const n = holders.get(d.id).length;
    parts.push(n ? `встречается у ${n} ${plural(n, ['сорта', 'сортов', 'сортов'])}` : 'не встречается в источниках');
  }
  return parts.join('; ');
}

function updateWheel() {
  const selected = state.varieties;
  for (const d of visibleTones) {
    const node = toneNodes.get(d.id);
    const present = selected.length ? selected.some((v) => PROFILES[v][d.id]) : holders.get(d.id).length > 0;
    node.classList.toggle('is-present', present);
    node.classList.toggle('is-active', d.id === state.descriptor);
    node.setAttribute('aria-pressed', String(d.id === state.descriptor));
    node.setAttribute('aria-label', toneLabel(d));
    node.setAttribute('tabindex', d.id === focusId ? '0' : '-1');
  }

  // Полосы сортов: у каждого сорта своё кольцо; длина полосы = интенсивность (1–3)
  bandsLayer.replaceChildren();
  const [r0, r1] = WHEEL.rings.varieties;
  const width = (r1 - r0) / Math.max(selected.length, 1);
  selected.forEach((v, k) => {
    const inner = r0 + k * width;
    const g = svgEl('g', { class: `band series-${k + 1}`, 'aria-hidden': 'true' });
    g.append(svgEl('path', { d: arcPath(inner, inner + width - 2, 0, 359.99), class: 'band__track' }));
    for (const d of visibleTones) {
      const p = PROFILES[v][d.id];
      if (!p) continue;
      const len = ((width - 2) * p.intensity) / 3;
      g.append(svgEl('path', { d: arcPath(inner, inner + len, d.start + 0.4, d.end - 0.4), class: 'band__bar' }));
    }
    bandsLayer.append(g);
  });
}

function updateLegend() {
  const selected = state.varieties;
  const legend = $('#wheel-legend');
  legend.replaceChildren(...selected.map((v) => {
    const n = Object.keys(PROFILES[v]).length;
    return el('li', {}, el('span', { class: `swatch ${seriesClass(v)}`, 'aria-hidden': 'true' }), `${v} — `,
      n ? `${n} ${plural(n, TONE_WORDS)}` : 'нет данных');
  }));
  const hint = selected.length
    ? 'Кольца идут от центра в порядке выбора сортов. Толщина полосы показывает интенсивность от 1 до 3.'
    : 'Выделены тона, для которых есть описания в источниках.';
  legend.append(el('li', { class: 'muted' }, hint));
}

// ── Подсказка при наведении и фокусе ─────────────────────────────────────

function showTip(id, clientX, clientY) {
  const d = BY_ID.get(id);
  tip.replaceChildren(el('strong', {}, capitalize(d.name)), el('span', { class: 'muted' }, ` · ${d.group}`));
  const list = state.varieties.length
    ? state.varieties.map((v) => el('span', { class: 'tip__row' }, el('span', { class: `swatch ${seriesClass(v)}`, 'aria-hidden': 'true' }),
      `${v}: ${PROFILES[v][id] ? `${PROFILES[v][id].intensity} из 3` : 'не указан'}`))
    : [el('span', { class: 'tip__row' }, (() => { const n = holders.get(id).length; return n ? `у ${n} ${plural(n, ['сорта', 'сортов', 'сортов'])}` : 'в источниках не встречается'; })())];
  tip.append(...list);
  // координаты — от блока, внутри которого подсказка позиционируется (figure.wheel), а не от колеса:
  // колесо стоит по центру и с отступами, иначе подсказка уезжает от указателя
  tip.hidden = false;
  const host = tip.offsetParent ?? box;
  const rect = host.getBoundingClientRect();
  const x = Math.min(Math.max(clientX - rect.left - host.clientLeft, 8), host.clientWidth - tip.offsetWidth - 8);
  tip.style.left = `${x}px`;
  const top = clientY + tip.offsetHeight + 20 > window.innerHeight ? clientY - tip.offsetHeight - 16 : clientY + 16;
  tip.style.top = `${top - rect.top - host.clientTop}px`;
}

function tipForNode(node) {
  const r = node.querySelector('text').getBoundingClientRect();
  showTip(node.dataset.id, r.left + r.width / 2, r.top + r.height / 2);
}

// ── Подробности о тоне ───────────────────────────────────────────────────

function evidenceItem(e) {
  const src = SOURCES[e.source];
  const cite = el('p', { class: 'evidence__source' },
    el('a', { href: src.url, rel: 'noopener', target: '_blank' }, src.title || src.url, el('span', { class: 'visually-hidden' }, ' (откроется в новой вкладке)')),
    ` · ${src.type}, обращение ${src.accessed}`);
  if (e.status === 'check') cite.append(' · ', el('span', { class: 'mark' }, STATUS_CHECK));
  return el('li', { class: 'evidence' }, el('blockquote', {}, `«${e.quote}»`), cite);
}

function renderDetails() {
  const id = state.descriptor;
  const summary = $('#tone-summary');
  summary.replaceChildren();
  if (id) {
    for (const v of state.varieties) {
      const match = PROFILES[v][id];
      summary.append(el('li', {}, el('span', { class: `swatch ${seriesClass(v)}`, 'aria-hidden': 'true' }),
        el('strong', {}, v), match ? meter(match.intensity) : el('span', { class: 'muted' }, 'тон не указан')));
    }
  }
  const jump = $('#wheel-jump');
  jump.hidden = !id;
  if (id) jump.textContent = `«${capitalize(BY_ID.get(id).name)}» · Подробнее ↓`;
  if (!id) {
    detailsBody.replaceChildren(el('p', { class: 'muted' }, 'Выберите тон на колесе — здесь появятся сорта, интенсивность, вещества, отвечающие за тон, и источники.'));
    return;
  }
  const d = BY_ID.get(id);
  const list = holders.get(id);
  const head = [el('p', { class: 'overline' }, `${shortCategory(d.category)} › ${d.group}`),
    el('h3', { class: 'details__title', id: 'details-tone', tabindex: '-1' }, capitalize(d.name))];
  if (!list.length) {
    detailsBody.replaceChildren(...head, el('p', {}, 'В собранных источниках этот тон не указан ни для одного сорта.'));
    return;
  }
  const items = list.map((v) => {
    const p = PROFILES[v][id];
    const compounds = [...new Set(p.evidence.map((e) => e.compound).filter(Boolean))];
    const actions = el('p', { class: 'details__actions' },
      el('a', { href: `${pageUrl('baza')}?variety=${encodeURIComponent(v)}` }, 'Образцы в базе'));
    if (!state.varieties.includes(v) && state.varieties.length < MAX_COMPARE) {
      actions.prepend(el('button', { type: 'button', class: 'link-button', 'data-add': v }, 'Сравнить'), ' · ');
    }
    return el('li', { class: 'holder' },
      el('p', { class: 'holder__head' },
        state.varieties.includes(v) ? el('span', { class: `swatch ${seriesClass(v)}`, 'aria-hidden': 'true' }) : null,
        el('strong', {}, v), ' ', meter(p.intensity)),
      compounds.length ? el('p', { class: 'holder__compound' }, el('span', { class: 'muted' }, 'Отвечает за тон: '), compounds.join('; ')) : null,
      el('ul', { class: 'evidence-list' }, ...p.evidence.map(evidenceItem)),
      actions);
  });
  detailsBody.replaceChildren(...head, el('p', { class: 'muted' }, `Встречается у ${list.length} ${plural(list.length, ['сорта', 'сортов', 'сортов'])}:`),
    el('ul', { class: 'holders' }, ...items));
}

// ── Текстовая версия колеса: профили выбранных сортов ────────────────────

function renderProfile() {
  const root = $('#profile');
  if (!state.varieties.length) {
    root.replaceChildren(el('p', { class: 'muted' }, 'Выберите сорт в списке «Сорта для сравнения» — здесь появится его профиль аромата списком.'));
    return;
  }
  root.replaceChildren(...state.varieties.map((v) => {
    const profile = PROFILES[v];
    const card = el('section', { class: 'profile panel', 'aria-label': `Профиль аромата: ${v}` },
      el('h3', { class: 'profile__title' }, el('span', { class: `swatch ${seriesClass(v)}`, 'aria-hidden': 'true' }), v));
    if (!Object.keys(profile).length) {
      card.append(el('p', {}, 'Описание аромата для сорта ещё не внесено.'));
      return card;
    }
    for (const cat of categories) {
      const groups = cat.groups.map((g) => [g, g.descriptors.filter((d) => profile[d.id])]).filter(([, ds]) => ds.length);
      if (!groups.length) continue;
      const dl = el('dl', { class: 'profile__groups' });
      for (const [g, ds] of groups) {
        dl.append(el('dt', {}, g.name), el('dd', {}, ...ds.flatMap((d, i) => [
          i ? ', ' : '', el('button', { type: 'button', class: 'link-button', 'data-tone': d.id }, d.name), ` ${profile[d.id].intensity}/3`])));
      }
      card.append(el('p', { class: 'overline' }, shortCategory(cat.name)), dl);
    }
    card.append(el('p', {}, el('a', { href: `${pageUrl('baza')}?variety=${encodeURIComponent(v)}` }, `Образцы сорта «${v}» в базе`)));
    return card;
  }));
}

// ── Выбор сортов ─────────────────────────────────────────────────────────

function buildPicker() {
  const list = $('#picker-list');
  for (const v of VARIETIES) {
    const n = Object.keys(PROFILES[v]).length;
    const id = `pick-${VARIETIES.indexOf(v)}`;
    list.append(el('div', { class: 'picker__item' },
      el('input', { type: 'checkbox', id, value: v }),
      el('label', { for: id }, el('span', { class: 'picker__swatch swatch', 'aria-hidden': 'true' }), v,
        el('span', { class: 'picker__n muted' }, n ? ` · ${n}` : ' · нет данных'))));
  }
}

function updatePicker() {
  const full = state.varieties.length >= MAX_COMPARE;
  for (const input of document.querySelectorAll('#picker-list input')) {
    const on = state.varieties.includes(input.value);
    input.checked = on;
    input.disabled = !on && full;
    input.nextElementSibling.querySelector('.picker__swatch').className = `picker__swatch swatch ${on ? seriesClass(input.value) : ''}`;
  }
  $('#picker-clear').hidden = !state.varieties.length;
  $('#picker-count').textContent = `${state.varieties.length}/${MAX_COMPARE}`;
  $('#picker-hint').textContent = full ? 'Выбрано три сорта — снимите отметку, чтобы выбрать другой.' : 'Число рядом с сортом — количество тонов.';
}

// ── Общая отрисовка и события ────────────────────────────────────────────

function syncUrl() {
  const params = new URLSearchParams(writeAromaState(state));
  if (manualView) params.set('g', group?.id ?? 'all');
  const query = params.size ? '?' + params : '';
  window.history.replaceState(null, '', window.location.pathname + query + window.location.hash);
}

function changeVarieties(varieties) {
  state.varieties = varieties;
  tip.hidden = true;
  const next = manualView ? group : defaultGroup();
  if (group !== next) {
    group = next;
    buildWheel();
  } else {
    updateWheel();
  }
  updatePicker();
  updateLegend();
  renderDetails();
  renderProfile();
  syncUrl();
}

function showGroup(next, manual = true) {
  tip.hidden = true;
  group = next;
  manualView = manual;
  if (group && state.descriptor && GROUP_BY_TONE.get(state.descriptor) !== group) {
    state.descriptor = null;
    renderDetails();
  }
  buildWheel();
  syncUrl();
}

function moveGroup(step) {
  const index = group ? groups.indexOf(group) : (step > 0 ? -1 : 0);
  showGroup(groups[(index + step + groups.length) % groups.length]);
}

function moveFocus(id) {
  if (id === focusId) return;
  toneNodes.get(focusId).setAttribute('tabindex', '-1');
  focusId = id;
  toneNodes.get(id).setAttribute('tabindex', '0');
}

// При смене тона профили, легенда и геометрия не меняются.
function selectTone(id) {
  if (!toneNodes.has(id)) showGroup(GROUP_BY_TONE.get(id));
  moveFocus(id);
  tip.hidden = true;
  if (state.descriptor === id) return;
  const previous = toneNodes.get(state.descriptor);
  if (previous) {
    previous.classList.remove('is-active');
    previous.setAttribute('aria-pressed', 'false');
  }
  state.descriptor = id;
  const node = toneNodes.get(id);
  node.classList.add('is-active');
  node.setAttribute('aria-pressed', 'true');
  renderDetails();
  syncUrl();
}

function searchTones() {
  const matches = findTones(descriptors, search.value);
  results.hidden = !search.value.trim();
  $('#search-status').textContent = results.hidden ? '' : `Найдено тонов: ${matches.length}`;
  results.replaceChildren(...matches.map((d) =>
    el('button', { type: 'button', 'data-match': d.id }, capitalize(d.name), el('span', { class: 'muted' }, d.group))));
  if (!results.hidden && !matches.length) results.textContent = 'Тоны не найдены. Проверьте написание.';
  results.scrollTop = 0;
}

function clearSearch() {
  search.value = '';
  searchTones();
}

function openMatch(id) {
  clearSearch();
  if (GROUP_BY_TONE.get(id) !== group || !manualView) showGroup(GROUP_BY_TONE.get(id));
  toneNodes.get(id).focus();
  selectTone(id);
}

function bindEvents() {
  compactView.addEventListener('change', () => {
    if (!manualView) showGroup(defaultGroup(), false);
  });
  groupSelect.addEventListener('change', () => showGroup(groups.find((g) => g.id === groupSelect.value) ?? null));
  $('#group-prev').addEventListener('click', () => moveGroup(-1));
  $('#group-next').addEventListener('click', () => moveGroup(1));
  search.addEventListener('input', searchTones);
  search.addEventListener('keydown', (e) => {
    const first = results.querySelector('button');
    if (e.key === 'Enter' && first && !e.isComposing) openMatch(first.dataset.match);
    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
  });
  results.addEventListener('click', (e) => {
    const match = e.target.closest('[data-match]');
    if (match) openMatch(match.dataset.match);
  });
  results.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { clearSearch(); search.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (e.target.previousElementSibling ?? search).focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); e.target.nextElementSibling?.focus(); }
  });
  $('#wheel-jump').addEventListener('click', (e) => {
    e.preventDefault();
    $('#details-tone')?.focus({ preventScroll: true });
    $('#details').scrollIntoView({ block: 'start' });
  });
  $('#picker-clear').addEventListener('click', () => {
    changeVarieties([]);
    $('#picker-list input').focus();
  });
  $('#picker-list').addEventListener('change', (e) => {
    const v = e.target.value;
    changeVarieties(e.target.checked ? [...state.varieties, v].slice(0, MAX_COMPARE) : state.varieties.filter((x) => x !== v));
  });

  svg.addEventListener('click', (e) => {
    const node = e.target.closest('.tone');
    if (node) selectTone(node.dataset.id);
  });
  svg.addEventListener('keydown', (e) => {
    const node = e.target.closest('.tone');
    if (!node) return;
    if (e.key === 'Escape') { tip.hidden = true; return; }
    const i = visibleTones.findIndex((d) => d.id === node.dataset.id);
    const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let next = null;
    if (Object.hasOwn(moves, e.key)) next = visibleTones[(i + moves[e.key] + visibleTones.length) % visibleTones.length];
    else if (e.key === 'Home') next = visibleTones[0];
    else if (e.key === 'End') next = visibleTones.at(-1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectTone(node.dataset.id);
      return;
    }
    if (!next) return;
    e.preventDefault();
    moveFocus(next.id);
    toneNodes.get(next.id).focus();
  });
  // Подсказка привязана к сектору. Движение внутри него не требует работы с DOM.
  svg.addEventListener('pointerover', (e) => {
    const node = e.target.closest('.tone');
    if (e.pointerType === 'touch' || !node) tip.hidden = true;
    else if (!node.contains(e.relatedTarget)) tipForNode(node);
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  svg.addEventListener('focusin', (e) => {
    const node = e.target.closest('.tone:focus-visible');
    if (node) tipForNode(node);
  });
  svg.addEventListener('focusout', () => { tip.hidden = true; });

  // «Сравнить» в подробностях и тона в текстовой версии
  document.addEventListener('click', (e) => {
    // нажатая кнопка исчезает при перерисовке — фокус переносим на заголовок подробностей,
    // иначе он падает в начало страницы и пользователь клавиатуры теряет место
    const add = e.target.closest('[data-add]');
    if (add && state.varieties.length < MAX_COMPARE) {
      changeVarieties([...state.varieties, add.dataset.add]);
      $('#details-tone')?.focus();
    }
    const tone = e.target.closest('[data-tone]');
    if (tone) {
      selectTone(tone.dataset.tone);
      $('#details-tone')?.focus({ preventScroll: true });
      $('#details').scrollIntoView({ block: 'nearest' });
    }
  });
}

// ── Запуск ───────────────────────────────────────────────────────────────

groupSelect.append(el('option', { value: 'all' }, `Всё колесо · ${descriptors.length} тонов`));
for (const category of categories) {
  const optgroup = el('optgroup', { label: category.name });
  for (const g of category.groups) optgroup.append(el('option', { value: g.id }, g.name));
  groupSelect.append(optgroup);
}
box.append(svg);
buildWheel();
buildPicker();
updatePicker();
updateLegend();
renderDetails();
renderProfile();
bindEvents();
syncUrl();
