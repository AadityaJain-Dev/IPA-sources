// The static index page (spec "Outputs on the publish branch"). Every row is written into the HTML, so the page works
// without a data request; app.js only filters, sorts and selects them.
// Source names and other text come from third parties: everything is escaped, and the page loads nothing external.
import { escapeHTML } from '../site.js';
import { COLUMNS, DEFAULT_STATE, KIND_LABELS, TRUST_LEVELS, sortSources, unverifiedTone } from './logic.js';
import { sprite } from './lucide.js';

const POLICY = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";

const KIND_ICONS = { telegram: 'send', repository: 'package', website: 'globe', developer: 'code-xml', mixed: 'shuffle' };

/** The words shown to visitors. */
const DEFINITIONS = [
  ['package', 'Source', 'One place apps come from, such as a Telegram channel or a website. You can add each one on its own.'],
  ['layout-grid', 'Apps', 'How many different apps the source has. A modded copy of an app counts separately.'],
  ['layers', 'Versions', 'Every download on offer, including older releases of an app.'],
  ['eye-off', 'Unverified', 'Downloads we haven\'t been able to open and look inside yet. 0 means all were checked.'],
  ['code-xml', 'Developer', 'A source holding one person\'s or team\'s own releases from GitHub.'],
  ['shuffle', 'Mixed', 'Downloads from file-sharing sites where we don\'t know who made them.'],
  ['shield-check', 'Verified / Trusted / Unverified / Caution', 'The maintainer\'s own rating of a source. Verified is the developer\'s own; Trusted is well regarded; Unverified is little reviewed; Caution has known problems. Hover or tap a rating to see why.'],
];

const STORE_NOTES = [
  ['Feather, Ksign, BariStore', 'Every Variant shows as its own app and installs. Feather and BariStore track updates per Variant.'],
  ['SideStore', 'Variants with a derived bundle ID install only after turning off Settings → Advanced → User Customizations → Bundle Identifier Check. The Variant that keeps the real bundle ID always installs.'],
  ['AltStore', 'Only the Variant that keeps the real bundle ID installs. The others fail with “bundle ID does not match”, and AltStore has no setting to skip that check.'],
];

const count = (value) => Number(value).toLocaleString('en-US');

function sourceIcon(source) {
  if (source.icon) return `<img class="avatar" src="${escapeHTML(source.icon)}" alt="" width="40" height="40" loading="lazy" decoding="async">`;
  return `<span class="avatar initial" aria-hidden="true">${escapeHTML([...String(source.name)][0] ?? '?')}</span>`;
}

/** Days without a good read of any of its feeds before a Source says so. */
const STALE_DAYS = 14;

/** The note under the name of a Source whose `lastRead` (a day) is too long before the run. */
function staleNote(lastRead, generatedAt) {
  const days = (Date.parse(generatedAt.slice(0, 10)) - Date.parse(lastRead)) / 86_400_000;
  return days > STALE_DAYS ? `<span class="stale">Not updated since ${escapeHTML(lastRead)}</span>` : '';
}

function row(source, highest, icon, generatedAt) {
  const name = escapeHTML(source.name);
  const url = escapeHTML(source.url);
  // In two parts, so a narrow column shortens the host and keeps the file name, the part that differs.
  const file = source.url.slice(source.url.lastIndexOf('/'));
  const shortened = `<span>${escapeHTML(source.url.slice(0, -file.length))}</span><span>${escapeHTML(file)}</span>`;
  const kind = escapeHTML(KIND_LABELS[source.kind] ?? source.kind);
  const trust = TRUST_LEVELS[source.trust];
  const why = source.trustReason ?? source.cautionReason ?? null;
  const reason = source.trust === 'caution' && why ? `<span class="reason">${escapeHTML(why)}</span>` : '';
  // A badge with a reason is a button that opens the reason in a popover: on hover with a mouse (app.js), on a tap or click.
  const tip = `why-${escapeHTML(source.slug)}`;
  const label = trust?.label ? `${icon(trust.icon)}${trust.label}` : '';
  const badge = !label ? ''
    : why ? `<button type="button" class="badge badge-${source.trust}" popovertarget="${tip}" aria-describedby="${tip}">${label}</button><div popover id="${tip}" role="tooltip" class="why">${escapeHTML(why)}</div>`
      : `<span class="badge badge-${source.trust}">${label}</span>`;
  return `
        <tr data-slug="${escapeHTML(source.slug)}" data-name="${name}" data-kind="${escapeHTML(source.kind)}" data-trust="${escapeHTML(source.trust ?? 'standard')}" data-apps="${Number(source.apps)}" data-entries="${Number(source.entries)}" data-unverified="${Number(source.unverified)}">
          <td class="c-pick"><input type="checkbox" class="pick" value="${url}" aria-label="Select ${name}"></td>
          <td class="c-name"><div class="who">${sourceIcon(source)}<div class="min-w-0"><span class="name">${name}</span>${staleNote(source.lastRead, generatedAt)}${reason}</div></div></td>
          <td class="c-trust">${badge}</td>
          <td class="c-kind"><span class="kind">${icon(KIND_ICONS[source.kind] ?? 'globe')}${kind}</span></td>
          <td class="c-num" data-label="Apps">${count(source.apps)}</td>
          <td class="c-num" data-label="Versions">${count(source.entries)}</td>
          <td class="c-num" data-label="Unverified"><span class="pill pill-${unverifiedTone(source.unverified, highest)}">${count(source.unverified)}</span></td>
          <td class="c-url"><div class="urlbox"><code title="${url}">${shortened}</code><button type="button" class="copy btn btn-small" data-url="${url}" aria-label="Copy the URL of ${name}">${icon('copy')}<span>Copy</span></button></div></td>
        </tr>`;
}

export function renderIndexHTML(index, { title = 'IPA Sources' } = {}) {
  const updated = new Date(index.generatedAt).toISOString().replace('T', ' ').slice(0, 16);
  const sources = sortSources(index.sources, DEFAULT_STATE);
  const highest = Math.max(0, ...sources.map((s) => Number(s.unverified)));

  const badges = Object.values(TRUST_LEVELS).flatMap((level) => level.icon ?? []);
  const { symbols, icon } = sprite([...badges, 'copy', ...Object.values(KIND_ICONS)]);
  const headers = Object.entries(COLUMNS).map(([key, { label, numeric }]) => `<th scope="col" class="h-${key}${numeric ? ' numeric' : ''}" data-column="${key}"><button type="button" class="sort" data-sort="${key}">${label}<span class="arrow" aria-hidden="true"></span></button></th>`).join('\n            ');
  const sortOptions = Object.entries(COLUMNS).map(([key, { label }]) => `<option value="${key}">${label}</option>`).join('');
  const kinds = Object.entries(KIND_LABELS).map(([kind, label]) => `<button type="button" class="chip" data-type="${kind}" aria-pressed="false">${icon(KIND_ICONS[kind])}${label}</button>`).join('\n          ');
  const definitions = DEFINITIONS.map(([symbol, term, meaning]) => `
        <div class="term"><span class="term-icon">${icon(symbol)}</span><div><dt>${escapeHTML(term)}</dt><dd>${escapeHTML(meaning)}</dd></div></div>`).join('');
  const notes = STORE_NOTES.map(([store, note]) => `<li><strong>${escapeHTML(store)}</strong>: ${escapeHTML(note)}</li>`).join('\n          ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light">
<title>${escapeHTML(title)}</title>
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="styles.css">
<script type="module" src="app.js"></script>
</head>
<body>
${symbols}
<div class="wrap">
  <header class="hero fade-in">
    <span class="logo">${icon('package-open')}</span>
    <div>
      <h1>${escapeHTML(title)}</h1>
      <p>Lists of iPhone and iPad apps you can add to a sideloading app, one list for each place the apps come from. Add only the ones you trust.</p>
    </div>
  </header>

  <ol class="steps fade-in">
    <li><span>1</span>Find sources, using the filters below.</li>
    <li><span>2</span>Tick the ones you want and copy the list.</li>
    <li><span>3</span>Paste it into your store app (BariStore takes up to 500 at once).</li>
  </ol>

  <section class="card fade-in" aria-labelledby="words">
    <h2 id="words">${icon('book-open')}What the words mean</h2>
    <dl class="terms">${definitions}
    </dl>
  </section>

  <section class="card filters fade-in" aria-label="Filter the sources">
    <label class="search">${icon('search')}<span class="sr-only">Search by name or URL</span><input type="search" id="q" placeholder="Search by source name or URL" autocomplete="off" spellcheck="false"></label>
    <div class="row" role="group" aria-label="Type">
          ${kinds}
    </div>
    <div class="row">
      <label class="check"><input type="checkbox" id="f-trusted">Verified or Trusted only</label>
      <label class="check"><input type="checkbox" id="f-verified">No unverified only</label>
      <label class="min">At least <input type="number" id="f-apps" min="0" step="1" inputmode="numeric" placeholder="0"> apps</label>
      <label class="min">At least <input type="number" id="f-versions" min="0" step="1" inputmode="numeric" placeholder="0"> versions</label>
      <button type="button" class="link" id="reset" hidden>${icon('rotate-ccw')}Reset filters</button>
    </div>
  </section>

  <div class="toolbar">
    <p id="shown" role="status">${count(sources.length)} of ${count(sources.length)} sources</p>
    <label class="sortby">Sort by <select id="sortby"><option value="">Recommended</option>${sortOptions}</select></label>
    <div class="row">
      <button type="button" class="btn" id="all">${icon('list-checks')}Select all</button>
      <button type="button" class="btn" id="none">${icon('x')}Clear selection</button>
    </div>
  </div>

  <div class="card table-card">
    <table>
      <thead>
          <tr>
            <th scope="col" class="h-pick"><span class="sr-only">Selected</span></th>
            ${headers}
          </tr>
      </thead>
      <tbody id="rows">${sources.map((source) => row(source, highest, icon, index.generatedAt)).join('')}
      </tbody>
    </table>
    <p class="empty" id="empty" hidden>No source matches these filters.</p>
  </div>

  <section class="card" id="selected" aria-labelledby="selected-title">
    <h2 id="selected-title">${icon('clipboard-list')}Selected sources</h2>
    <p class="hint">One URL per line, ready for your store’s bulk import.</p>
    <div class="row">
      <button type="button" class="btn btn-primary" id="copyall">${icon('copy')}<span>Copy list</span></button>
      <span id="count" role="status">0 selected</span>
    </div>
    <textarea id="list" readonly aria-label="Selected source URLs, one per line" placeholder="Tick sources in the table and their URLs appear here."></textarea>
  </section>

  <section class="card notes" aria-labelledby="stores">
    <h2 id="stores">${icon('smartphone')}Store compatibility</h2>
    <ul>
          ${notes}
    </ul>
    <p>Some Sources publish several tweaks of one app. Each tweak (Variant) is its own app here, with its own bundle ID that never changes once published. Each description starts with what the IPA itself contains.</p>
    <p>A <strong>Developer</strong> Source holds the versions one developer publishes on their own GitHub releases, named after that developer.</p>
    <p><strong>Unclassified</strong> mixes downloads on shared file hosts whose Source is not known. Add it only if you trust all of them.</p>
  </section>

  <footer>Covers ${count(index.aggregate.entries)} versions. Last updated <time datetime="${escapeHTML(index.generatedAt)}">${escapeHTML(updated)} UTC</time>.</footer>
</div>

<div class="dock" id="dock" hidden>
  <span id="dock-count">0 selected</span>
  <button type="button" class="btn btn-primary" id="dock-copy">${icon('copy')}<span>Copy list</span></button>
</div>
</body>
</html>
`;
}
