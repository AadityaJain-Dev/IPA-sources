// index.json, index.html and the run report (spec "Outputs on the publish branch").
// Source names and other text come from third parties: everything is escaped, and the page loads nothing external.

const KIND_LABELS = { telegram: 'Telegram', repository: 'Repository', website: 'Website', developer: 'Developer', mixed: 'Mixed' };

export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Markdown-safe text for tables and lists in the report. */
export function escapeMarkdown(value) {
  return String(value ?? '').replace(/[\\`*_{}[\]<>|#]/g, (c) => `\\${c}`).replace(/\s+/g, ' ').trim();
}

/** index.json: run summary plus one record per Source. */
export function buildIndex({ generatedAt, entryCount, sources }) {
  return {
    generatedAt,
    aggregate: { entries: entryCount },
    sources: sources.map(({ slug, name, kind, url, apps, entries, unverified, trust, cautionReason, icon }) => ({ slug, name, kind, url, apps, entries, unverified, trust, cautionReason, icon })),
  };
}

const STORE_NOTES = [
  ['Feather, Ksign, BariStore', 'Every Variant shows as its own app and installs. Feather and BariStore track updates per Variant.'],
  ['SideStore', 'Variants with a derived bundle ID install only after turning off Settings → Advanced → Bundle Identifier Check. The Variant that keeps the real bundle ID always installs.'],
  ['AltStore', 'Only the Variant that keeps the real bundle ID installs. The others fail with “bundle ID does not match”, and AltStore has no setting to skip that check.'],
];

/** The static index page. */
export function renderIndexHTML(index, { title = 'IPA Sources' } = {}) {
  const updated = new Date(index.generatedAt);
  const rows = index.sources.map((source) => `
      <tr>
        <td><input type="checkbox" class="pick" value="${escapeHTML(source.url)}" aria-label="Select ${escapeHTML(source.name)}"></td>
        <td>${escapeHTML(source.name)}${source.slug === 'unclassified' ? ' <span class="tag">mixed</span>' : ''}</td>
        <td>${escapeHTML(KIND_LABELS[source.kind] ?? source.kind)}</td>
        <td class="num">${Number(source.apps)}</td>
        <td class="num">${Number(source.entries)}</td>
        <td class="num">${Number(source.unverified)}</td>
        <td class="url"><code>${escapeHTML(source.url)}</code> <button type="button" class="copy" data-url="${escapeHTML(source.url)}">Copy</button></td>
      </tr>`).join('');
  const notes = STORE_NOTES.map(([store, note]) => `<li><strong>${escapeHTML(store)}</strong>: ${escapeHTML(note)}</li>`).join('\n        ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'">
<meta name="referrer" content="no-referrer">
<title>${escapeHTML(title)}</title>
<style>
  :root { color-scheme: light dark; --line: #8884; --muted: #888; --accent: #2f6fde; }
  body { font: 15px/1.5 system-ui, -apple-system, sans-serif; margin: 0 auto; padding: 1.5rem 1rem 3rem; max-width: 72rem; }
  h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
  h2 { font-size: 1.1rem; margin-top: 2rem; }
  .muted { color: var(--muted); }
  table { border-collapse: collapse; width: 100%; font-size: 14px; }
  th, td { border-bottom: 1px solid var(--line); padding: .4rem .5rem; text-align: left; vertical-align: top; }
  th { font-weight: 600; white-space: nowrap; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .url code { font-size: 12px; word-break: break-all; }
  .tag { font-size: 11px; border: 1px solid var(--line); border-radius: 4px; padding: 0 .3rem; color: var(--muted); }
  button { font: inherit; font-size: 12px; padding: .15rem .5rem; border: 1px solid var(--line); border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  textarea { width: 100%; box-sizing: border-box; min-height: 8rem; font: 12px ui-monospace, monospace; }
  .bar { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin: .5rem 0; }
  .scroll { overflow-x: auto; }
</style>
</head>
<body>
<h1>${escapeHTML(title)}</h1>
<p class="muted">One source per original Source (${Number(index.aggregate.entries)} builds). Last updated <time datetime="${escapeHTML(index.generatedAt)}">${escapeHTML(updated.toISOString().replace('T', ' ').slice(0, 16))} UTC</time>.</p>

<h2>Sources</h2>
<p class="muted">Tick the Sources you trust, then copy the list below into your store’s bulk import (BariStore takes up to 500 at once). “Unverified” counts builds whose IPA, or its Info.plist, has not been read.</p>
<div class="bar"><button type="button" id="all">Select all</button><button type="button" id="none">Select none</button></div>
<div class="scroll">
<table>
  <thead><tr><th></th><th>Source</th><th>Kind</th><th class="num">Apps</th><th class="num">Builds</th><th class="num">Unverified</th><th>Source URL</th></tr></thead>
  <tbody>${rows}
  </tbody>
</table>
</div>

<h2>Selected</h2>
<div class="bar"><span id="count" class="muted">0 selected</span><button type="button" id="copyall">Copy list</button></div>
<textarea id="list" readonly aria-label="Selected source URLs, one per line"></textarea>

<h2>Store compatibility</h2>
<ul>
        ${notes}
</ul>
<p>Some Sources publish several tweaks of one app. Each tweak (Variant) is its own app here, with its own bundle ID that never changes once published. Each description starts with what the IPA itself contains.</p>
<p>A <strong>Developer</strong> Source holds the builds one developer publishes on their own GitHub releases, named after that developer.</p>
<p><strong>Unclassified</strong> mixes builds on shared file hosts whose Source is not known. Add it only if you trust all of them.</p>

<script>
  const picks = [...document.querySelectorAll('.pick')];
  const list = document.getElementById('list');
  const count = document.getElementById('count');
  function update() {
    const urls = picks.filter((p) => p.checked).map((p) => p.value);
    list.value = urls.join('\\n');
    count.textContent = urls.length + ' selected';
  }
  async function copy(text, button) {
    try { await navigator.clipboard.writeText(text); } catch { list.focus(); list.select(); }
    const old = button.textContent; button.textContent = 'Copied'; setTimeout(() => { button.textContent = old; }, 1200);
  }
  picks.forEach((p) => p.addEventListener('change', update));
  document.getElementById('all').onclick = () => { picks.forEach((p) => { p.checked = true; }); update(); };
  document.getElementById('none').onclick = () => { picks.forEach((p) => { p.checked = false; }); update(); };
  document.getElementById('copyall').onclick = (e) => copy(list.value, e.currentTarget);
  document.querySelectorAll('.copy').forEach((b) => { b.onclick = () => copy(b.dataset.url, b); });
  update();
</script>
</body>
</html>
`;
}

function list(items, render, limit = 50) {
  if (!items.length) return '_None._\n';
  const shown = items.slice(0, limit).map((item) => `- ${render(item)}`).join('\n');
  return `${shown}\n${items.length > limit ? `- …and ${items.length - limit} more\n` : ''}`;
}

/** The seed report in Markdown (.cache/seed-report.md): this run, then where every IPA stands. */
export function renderSeedReport(summary, { generatedAt }) {
  const t = summary.totals;
  const lines = [`# Seed report, ${generatedAt}`, ''];
  lines.push('## This run', '');
  lines.push(`- Read: ${summary.done} of ${summary.total} (ok ${summary.ok}, failed ${summary.failed}, unreadable ${summary.unreadable})`);
  if (summary.stoppedReason) lines.push(`- **Stopped early: ${escapeMarkdown(summary.stoppedReason)}**`);
  lines.push('');
  lines.push('## All IPAs', '');
  lines.push(`- URLs in the Aggregate Repo: ${t.urls}`);
  lines.push(`- ok: ${t.ok} (damaged zips among them: ${t.damaged.length}; unchecked: ${t.unchecked?.length ?? 0})`);
  lines.push(`- failed, retried later: ${t.failed}`);
  lines.push(`- unreadable, rechecked weekly: ${t.unreadable}`);
  lines.push(`- never tried: ${t.neverTried}`, '');
  const open = Object.entries(t.byHost)
    .filter(([, r]) => r.failed + r.unreadable + r.neverTried > 0)
    .sort((a, b) => b[1].neverTried - a[1].neverTried || a[0].localeCompare(b[0]));
  lines.push('## Hosts with IPAs left', '');
  if (!open.length) lines.push('_None._', '');
  else {
    lines.push('| Host | ok | failed | unreadable | never tried |', '| --- | ---: | ---: | ---: | ---: |');
    for (const [host, r] of open) lines.push(`| ${escapeMarkdown(host)} | ${r.ok} | ${r.failed} | ${r.unreadable} | ${r.neverTried} |`);
    lines.push('');
  }
  const day = (iso) => String(iso).slice(0, 10);
  lines.push('## Unreachable hosts (checked again a week later)', '', list(summary.unreachableHosts ?? [], (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read, next check ${day(h.nextCheckAt)} (${escapeMarkdown(h.reason)})`));
  if (summary.skippedHosts?.length) lines.push('## Hosts skipped this run', '', list(summary.skippedHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read (${escapeMarkdown(h.reason)})`));
  lines.push('## Failed or unreadable IPAs', '', list(t.problems, (f) => `${f.status} (try ${f.tries}${f.nextTryAt ? `, next ${day(f.nextTryAt)}` : ''}): ${escapeMarkdown(f.reason)} · ${escapeMarkdown(f.url)}`, 1000));
  lines.push('## Damaged zips (published with a note)', '', list(t.damaged, (d) => `${escapeMarkdown(d.damaged)} · ${escapeMarkdown(d.url)}`, 1000));
  lines.push('## Unchecked IPAs (Info.plist not read; published as unchecked)', '', list(t.unchecked ?? [], (d) => `${escapeMarkdown(d.unchecked)} · ${escapeMarkdown(d.url)}`, 1000));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

/** The run report in Markdown, for the GitHub step summary and the artifact. */
export function renderReport(run) {
  const i = run.inspection ?? {};
  const lines = [];
  lines.push(`# Run report, ${run.generatedAt}`, '');
  lines.push(`- Aggregate Repo: ${run.entryCount} Entries`);
  lines.push(`- Source Files written: ${run.sources.length}, with ${run.sources.reduce((s, x) => s + x.apps, 0)} apps`);
  lines.push(`- Unclassified Entries: ${run.unclassified}`);
  if (run.developerSources) {
    const { total, added } = run.developerSources;
    lines.push(`- Developer Sources: ${total}${added.length ? `, new this run: ${added.map(escapeMarkdown).join(', ')}` : ''}`);
  }
  if (run.repoSizeBytes !== undefined) lines.push(`- Publish folder size: ${(run.repoSizeBytes / 1e6).toFixed(1)} MB`);
  lines.push('');
  lines.push('## IPA reads', '');
  lines.push(`- Read this run: ${i.done ?? 0} of ${i.total ?? 0} (ok ${i.ok ?? 0}, failed ${i.failed ?? 0}, unreadable ${i.unreadable ?? 0})`);
  lines.push(`- Never tried before this run: ${i.neverTried ?? 0}; retries due: ${i.dueRetries ?? 0}; retries waiting: ${i.waitingRetries ?? 0}; weekly rechecks due: ${i.dueRechecks ?? 0}; rechecks waiting: ${i.waitingRechecks ?? 0}; left for later runs (budget): ${i.overBudget ?? 0}`);
  if (i.stoppedReason) lines.push(`- **Stopped early: ${escapeMarkdown(i.stoppedReason)}**`);
  lines.push(`- Unverified builds published: ${run.sources.reduce((s, x) => s + x.unverified, 0)}`);
  lines.push('');
  if (i.unreachableHosts?.length) lines.push('### Unreachable hosts (checked again a week later)', '', list(i.unreachableHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read, next check ${String(h.nextCheckAt).slice(0, 10)}${h.markedThisRun ? ' (new this run)' : ''} (${escapeMarkdown(h.reason)})`));
  if (i.skippedHosts?.length) lines.push('### Hosts skipped', '', list(i.skippedHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read (${escapeMarkdown(h.reason)})`));
  lines.push('### Failed or unreadable IPAs', '', list(i.failures ?? [], (f) => `${f.status} (try ${f.tries}): ${escapeMarkdown(f.reason)} · ${escapeMarkdown(f.url)}`));
  const c = run.corrections ?? { minOSVersion: 0, size: 0, bundleID: 0, version: 0 };
  lines.push('## Values corrected by the IPA', '');
  lines.push(`- Minimum iOS: ${c.minOSVersion} · size: ${c.size} · bundle ID: ${c.bundleID} · version: ${c.version}`, '');
  if (run.unknownTrustSlugs?.length) lines.push('## Slugs in trust.json that match no Source', '', list(run.unknownTrustSlugs, escapeMarkdown));
  lines.push('## Unknown Download Origins', '', list(run.unknownOrigins ?? [], ([origin, n]) => `${escapeMarkdown(origin)}: ${n}`));
  lines.push('## Library names not seen before', '', list(run.unknownLibraries ?? [], (name) => `\`${String(name).replace(/`/g, '')}\``, 100));
  lines.push('## New Variants', '', list(run.newVariants ?? [], (v) => `${escapeMarkdown(v.source)}: ${escapeMarkdown(v.name)} → \`${v.id}\` (Fingerprint \`${String(v.fingerprint).replace(/`/g, '')}\`)`, 100));
  lines.push('## Apps or versions left out by validation', '', list(run.dropped ?? [], (d) => `${escapeMarkdown(d.source)}: ${escapeMarkdown(d.name)}${d.versionsOnly ? ' (some versions)' : ''}: ${escapeMarkdown(d.problems.join('; '))}`));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}
