// The index page's behaviour (published as app.js): filtering, sorting, the URL hash, selection and copying.
import { DEFAULT_STATE, NO_SORT, fromHash, matches, nextSort, sortSources, toHash, wholeNumber } from './logic.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const body = $('#rows');
const rows = [...body.rows];
const sources = rows.map((row) => {
  const { slug, name, kind, trust, apps, entries, unverified } = row.dataset;
  const pick = row.querySelector('.pick');
  return { slug, name, kind, trust, apps: Number(apps), entries: Number(entries), unverified: Number(unverified), url: pick.value, row, pick };
});

const inputs = { q: $('#q'), trusted: $('#f-trusted'), verified: $('#f-verified'), apps: $('#f-apps'), versions: $('#f-versions') };
const chips = $$('.chip');
const sortBy = $('#sortby');
const list = $('#list');
const dock = $('#dock');
const number = (value) => value.toLocaleString('en-US');

let state = fromHash(location.hash);
let selectedInView = false;

/** Puts the state into the form, after a load, a shared link or a reset. */
function fillForm() {
  inputs.q.value = state.q;
  inputs.trusted.checked = state.trusted;
  inputs.verified.checked = state.verified;
  inputs.apps.value = state.apps || '';
  inputs.versions.value = state.versions || '';
}

function showFilters() {
  let visible = 0;
  for (const source of sources) {
    source.row.hidden = !matches(source, state);
    if (!source.row.hidden) visible += 1;
  }
  for (const chip of chips) chip.setAttribute('aria-pressed', String(state.types.includes(chip.dataset.type)));
  $('#shown').textContent = `${number(visible)} of ${number(sources.length)} sources`;
  $('#empty').hidden = visible > 0;
  $('#reset').hidden = toHash({ ...state, ...NO_SORT }) === '';
}

function showSort() {
  const order = sortSources(sources, state);
  if (order.some((source, i) => body.rows[i] !== source.row)) body.append(...order.map((source) => source.row));
  for (const header of $$('th[data-column]')) {
    const sorted = header.dataset.column === state.sort;
    if (sorted) header.setAttribute('aria-sort', state.dir === 'asc' ? 'ascending' : 'descending');
    else header.removeAttribute('aria-sort');
  }
  sortBy.value = state.sort ?? '';
}

function showSelection() {
  const selected = sources.filter((source) => source.pick.checked);
  const hidden = selected.filter((source) => source.row.hidden).length;
  list.value = selected.map((source) => source.url).join('\n');
  const text = `${number(selected.length)} selected${hidden ? ` (${number(hidden)} hidden by filters)` : ''}`;
  $('#count').textContent = text;
  $('#dock-count').textContent = text;
  dock.hidden = !selected.length || selectedInView;
}

function update(change) {
  state = { ...state, ...change };
  history.replaceState(null, '', toHash(state) || location.pathname + location.search);
  showFilters();
  showSort();
  showSelection();
}

async function copy(text, button, fallback) {
  const label = button.querySelector('span');
  button.label ??= label.textContent; // before the first change, so a second click cannot save "Copied"
  try {
    await navigator.clipboard.writeText(text);
    label.textContent = 'Copied';
    button.classList.add('copied');
  } catch {
    fallback(); // no clipboard access: leave the text selected for Ctrl+C
    label.textContent = 'Press Ctrl+C';
  }
  clearTimeout(button.timer);
  button.timer = setTimeout(() => {
    label.textContent = button.label;
    button.classList.remove('copied');
  }, 1600);
}

const copyList = (event) => {
  if (list.value) copy(list.value, event.currentTarget, () => { list.focus(); list.select(); });
};

inputs.q.addEventListener('input', () => update({ q: inputs.q.value }));
for (const key of ['trusted', 'verified']) inputs[key].addEventListener('change', () => update({ [key]: inputs[key].checked }));
for (const key of ['apps', 'versions']) inputs[key].addEventListener('input', () => update({ [key]: wholeNumber(inputs[key].value) }));
for (const chip of chips) {
  chip.addEventListener('click', () => {
    const { type } = chip.dataset;
    update({ types: state.types.includes(type) ? state.types.filter((t) => t !== type) : [...state.types, type] });
  });
}
$('#reset').addEventListener('click', () => {
  update({ ...DEFAULT_STATE, sort: state.sort, dir: state.dir });
  fillForm();
});
for (const button of $$('.sort')) button.addEventListener('click', () => update(nextSort(state, button.dataset.sort)));
sortBy.addEventListener('change', () => update(sortBy.value ? nextSort(NO_SORT, sortBy.value) : NO_SORT));

body.addEventListener('change', showSelection);
body.addEventListener('click', (event) => {
  const button = event.target.closest('.copy');
  if (!button) return;
  copy(button.dataset.url, button, () => {
    const code = button.parentElement.querySelector('code');
    code.textContent = button.dataset.url; // in one piece: a selection across the two parts gets a line break
    getSelection().selectAllChildren(code);
  });
});
$('#all').addEventListener('click', () => {
  for (const source of sources) if (!source.row.hidden) source.pick.checked = true;
  showSelection();
});
$('#none').addEventListener('click', () => {
  for (const source of sources) source.pick.checked = false;
  showSelection();
});
// Trust reasons. A badge's popovertarget opens its reason on a tap or click; a mouse also opens it on hover. A click
// on a badge whose reason a hover opened keeps it open instead of closing it.
const GAP = 6;
const MARGIN = 8;
for (const badge of $$('.badge[popovertarget]')) {
  const tip = document.getElementById(badge.getAttribute('popovertarget'));
  let byHover = false;
  badge.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse' || tip.matches(':popover-open')) return;
    byHover = true;
    tip.showPopover();
  });
  badge.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse' && byHover && tip.matches(':popover-open')) tip.hidePopover();
  });
  badge.addEventListener('click', (event) => {
    if (!byHover || !tip.matches(':popover-open')) return;
    event.preventDefault();
    byHover = false;
  });
  tip.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') tip.style.visibility = 'hidden';
    else byHover = false;
  });
  tip.addEventListener('toggle', (event) => {
    if (event.newState !== 'open') return;
    const at = badge.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const below = at.bottom + GAP;
    tip.style.inset = 'auto';
    tip.style.margin = '0';
    tip.style.left = `${Math.max(MARGIN, Math.min(at.left, innerWidth - width - MARGIN))}px`;
    tip.style.top = `${below + height <= innerHeight - MARGIN ? below : Math.max(MARGIN, at.top - GAP - height)}px`;
    tip.style.visibility = '';
  });
}
// A placed reason would drift from its badge when anything scrolls, so it closes instead.
addEventListener('scroll', () => {
  for (const tip of $$('.why:popover-open')) tip.hidePopover();
}, { capture: true, passive: true });

$('#copyall').addEventListener('click', copyList);
$('#dock-copy').addEventListener('click', copyList);
new IntersectionObserver(([entry]) => {
  selectedInView = entry.isIntersecting;
  showSelection();
}).observe($('#selected'));
addEventListener('hashchange', () => {
  state = fromHash(location.hash);
  fillForm();
  update();
});

fillForm();
update();
