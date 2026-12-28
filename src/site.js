// index.json and the run report (spec "Outputs on the publish branch"). The page is in page/.
// Source names and other text come from third parties: everything is escaped.
import { partName, partFlag } from './seed-part.js';

/** A run reads "never tried" URLs; above this share of all URLs the report warns that something is off. */
const NEW_URL_WARNING_RATIO = 0.03;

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
    sources: sources.map(({ slug, name, kind, url, apps, entries, unverified, trust, trustReason = null, cautionReason, icon, lastRead = null }) => ({ slug, name, kind, url, apps, entries, unverified, trust, trustReason, cautionReason, icon, lastRead })),
  };
}

function list(items, render, limit = 50) {
  if (!items.length) return '_None._\n';
  const shown = items.slice(0, limit).map((item) => `- ${render(item)}`).join('\n');
  return `${shown}\n${items.length > limit ? `- …and ${items.length - limit} more\n` : ''}`;
}

/** One line per pass (src/passes.js): counts only, never what was read. */
function passLines(passes) {
  return passes.map((p) => {
    const extra = [
      p.waiting && `${p.waiting} waiting for a retry`,
      p.held && `${p.held} held back (unreachable hosts)`,
      p.notAttempted && `${p.notAttempted} not read`,
    ].filter(Boolean);
    return `- ${p.name}: read ${p.done} of ${p.total} (ok ${p.ok}, failed ${p.failed}, unreadable ${p.unreadable}); ${p.overBudget} left for later runs (budget)${extra.map((text) => `; ${text}`).join('')}`;
  });
}

/** The seed report in Markdown (.cache/seed-report.md): this run, then where every IPA stands. */
export function renderSeedReport(summary, { generatedAt }) {
  const t = summary.totals;
  const lines = [`# Seed report, ${generatedAt}`, ''];
  if (summary.part) lines.push(`This seed read ${partName(summary.part)} (\`${partFlag(summary.part)}\`). Every count below covers that part only.`, '');
  lines.push('## This run', '');
  lines.push(`- Read: ${summary.done} of ${summary.total} (ok ${summary.ok}, failed ${summary.failed}, unreadable ${summary.unreadable})`);
  if (summary.stoppedReason) lines.push(`- **Stopped early: ${escapeMarkdown(summary.stoppedReason)}**`);
  lines.push('');
  if (summary.passes?.length) lines.push('## Passes', '', ...passLines(summary.passes), '');
  lines.push(summary.part ? `## IPAs of ${partName(summary.part)}` : '## All IPAs', '');
  lines.push(`- URLs in ${summary.part ? partName(summary.part) : 'the Aggregate Repo'}: ${t.urls}`);
  lines.push(`- ok: ${t.ok} (damaged zips among them: ${t.damaged.length}; unchecked: ${t.unchecked?.length ?? 0})`);
  lines.push(`- failed, retried later: ${t.failed}`);
  lines.push(`- unreadable, rechecked weekly: ${t.unreadable}`);
  lines.push(`- never tried: ${t.neverTried}`);
  lines.push(`- ok records below facts version ${t.factsVersion} (the next seed reads them again): ${t.outdated}`, '');
  const open = Object.entries(t.byHost)
    .filter(([, r]) => r.failed + r.unreadable + r.neverTried + r.outdated > 0)
    .sort((a, b) => b[1].neverTried - a[1].neverTried || a[0].localeCompare(b[0]));
  lines.push('## Hosts with IPAs left', '');
  if (!open.length) lines.push('_None._', '');
  else {
    lines.push(`| Host | ok | failed | unreadable | never tried | below version ${t.factsVersion} |`, '| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const [host, r] of open) lines.push(`| ${escapeMarkdown(host)} | ${r.ok} | ${r.failed} | ${r.unreadable} | ${r.neverTried} | ${r.outdated} |`);
    lines.push('');
  }
  const day = (iso) => String(iso).slice(0, 10);
  lines.push('## Unreachable hosts (checked again a week later)', '', list(summary.unreachableHosts ?? [], (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read, next check ${day(h.nextCheckAt)} (${escapeMarkdown(h.reason)})`));
  if (summary.skippedHosts?.length) lines.push('## Hosts skipped this run', '', list(summary.skippedHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read (${escapeMarkdown(h.reason)})`));
  if (summary.failedUpgrades?.length) lines.push('## Upgrades that failed (old facts kept, tried again next seed)', '', list(summary.failedUpgrades, (f) => `${escapeMarkdown(f.reason)} · ${escapeMarkdown(f.url)}`, 1000));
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
  if (run.ownIcons) lines.push(`- Apps published with our icon: ${run.ownIcons}`);
  lines.push(`- Unclassified Entries: ${run.unclassified}`);
  if (run.fromArchive) {
    const total = run.fromArchive.reduce((sum, row) => sum + row.count, 0);
    const bySource = run.fromArchive.map((row) => `${escapeMarkdown(row.slug)} ${row.count}`).join(', ');
    lines.push(`- Entries published only from the archive (no input lists them today): ${total}${total ? ` (${bySource})` : ''}`);
  }
  if (run.failedInputs?.length) {
    lines.push('- **Failed inputs (their Entries stay published from the archive):**');
    for (const { input, error, lastGoodRead } of run.failedInputs) {
      lines.push(`  - ${escapeMarkdown(input.replace(/^feed:/, ''))}: ${escapeMarkdown(error)} (last good read ${escapeMarkdown(lastGoodRead ?? 'never')})`);
    }
  }
  if (run.skippedVersions?.length) {
    const feeds = run.skippedVersions.map(({ input, skipped }) => `${escapeMarkdown(input.replace(/^feed:/, ''))}: ${skipped.map((s) => `${escapeMarkdown(s.reason)} ${s.count}`).join(', ')}`);
    lines.push(`- Skipped versions in feeds: ${feeds.join('; ')}`);
  }
  if (run.emptyFeeds?.length) lines.push(`- Feeds with no Entries: ${run.emptyFeeds.map(escapeMarkdown).join(', ')}`);
  if (run.unknownFeeds?.length) lines.push(`- Entries of feeds no longer in feeds.json (now Unclassified): ${run.unknownFeeds.map(([slug, n]) => `${escapeMarkdown(slug)} ${n}`).join(', ')}`);
  if (run.developerSources) {
    const { total, added } = run.developerSources;
    lines.push(`- Developer Sources: ${total}${added.length ? `, new this run: ${added.map(escapeMarkdown).join(', ')}` : ''}`);
  }
  if (run.repoSizeBytes !== undefined) lines.push(`- Publish folder size: ${(run.repoSizeBytes / 1e6).toFixed(1)} MB`);
  if (run.appStore) {
    const { requests, found, missing, failed, failures } = run.appStore;
    const why = failures.length ? ` (${failures.map(escapeMarkdown).join(', ')})` : '';
    lines.push(`- App Store lookup: ${requests} requests, ${found} found, ${missing} missing, ${failed} failed${why}`);
  }
  lines.push('');
  lines.push('## IPA reads', '');
  lines.push(`- Read this run: ${i.done ?? 0} of ${i.total ?? 0} (ok ${i.ok ?? 0}, failed ${i.failed ?? 0}, unreadable ${i.unreadable ?? 0})`);
  lines.push(`- Never tried before this run: ${i.neverTried ?? 0}; retries due: ${i.dueRetries ?? 0}; retries waiting: ${i.waitingRetries ?? 0}; weekly rechecks due: ${i.dueRechecks ?? 0}; rechecks waiting: ${i.waitingRechecks ?? 0}; left for later runs (budget): ${i.overBudget ?? 0}`);
  if (i.neverTried > 0) lines.push(`- Never tried, by host: ${(i.neverTriedByHost ?? []).slice(0, 5).map((h) => `${escapeMarkdown(h.host)} ${h.count}`).join(', ')}`);
  if (i.urlCount && i.neverTried > i.urlCount * NEW_URL_WARNING_RATIO) {
    lines.push(`- **Unusually many new IPA URLs: ${i.neverTried} of ${i.urlCount} (more than ${NEW_URL_WARNING_RATIO * 100}%).** Check whether a host changed its URLs, for example a token that rotates. The facts store finds records by URL, so such URLs are read again.`);
  }
  if (run.pruned) {
    const { marked, cleared, restored, archived, pruneAfterDays } = run.pruned;
    const fromArchive = restored ? ` (${restored} from the archive)` : '';
    lines.push(`- Facts records: ${marked} newly without an Entry, ${cleared + restored} back${fromArchive}, ${archived} archived after ${pruneAfterDays} days`);
  }
  if (i.stoppedReason) lines.push(`- **Stopped early: ${escapeMarkdown(i.stoppedReason)}**`);
  lines.push(`- Unverified builds published: ${run.sources.reduce((s, x) => s + x.unverified, 0)}`);
  lines.push('');
  if (i.passes?.length) lines.push('### Passes', '', ...passLines(i.passes), '');
  if (i.unreachableHosts?.length) lines.push('### Unreachable hosts (checked again a week later)', '', list(i.unreachableHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read, next check ${String(h.nextCheckAt).slice(0, 10)}${h.markedThisRun ? ' (new this run)' : ''} (${escapeMarkdown(h.reason)})`));
  if (i.skippedHosts?.length) lines.push('### Hosts skipped this run', '', list(i.skippedHosts, (h) => `${escapeMarkdown(h.host)}: ${h.notRead} not read (${escapeMarkdown(h.reason)})`));
  lines.push('### Failed or unreadable IPAs', '', list(i.failures ?? [], (f) => `${f.status} (try ${f.tries}): ${escapeMarkdown(f.reason)} · ${escapeMarkdown(f.url)}`));
  const c = run.corrections ?? { minOSVersion: 0, size: 0, bundleID: 0, version: 0 };
  lines.push('## Values corrected by the IPA', '');
  lines.push(`- Minimum iOS: ${c.minOSVersion} · size: ${c.size} · bundle ID: ${c.bundleID} · version: ${c.version}`, '');
  if (run.unknownTrustSlugs?.length) lines.push('## Slugs in trust.json that match no Source', '', list(run.unknownTrustSlugs, escapeMarkdown));
  if (run.unratedSlugs?.length) lines.push('## Sources with no Trust Level in trust.json (shown as Standard)', '', list(run.unratedSlugs, escapeMarkdown));
  if (run.sharedBundleIDs) {
    const { count, apps, mixed, top } = run.sharedBundleIDs;
    lines.push('## Shared Bundle IDs', '', `- Shared Bundle IDs: ${count}, covering ${apps} apps; ${mixed} carry two or more Fingerprints`);
    // A bundle ID comes from a third party: nothing in it may end its code span or its line.
    lines.push(...top.map((row) => `- \`${String(row.bundleID).replace(/`/g, '').replace(/\s+/g, ' ')}\`: ${row.sources} Source Files, ${row.fingerprints} Fingerprints`), '');
  }
  lines.push('## Unknown Download Origins', '', list(run.unknownOrigins ?? [], ([origin, n]) => `${escapeMarkdown(origin)}: ${n}`));
  lines.push('## Unknown Entry categories (published as other)', '', list(run.unknownCategories ?? [], ([value, n]) => `${escapeMarkdown(value)}: ${n}`));
  lines.push('## Library names not seen before', '', list(run.unknownLibraries ?? [], (name) => `\`${String(name).replace(/`/g, '')}\``, 100));
  lines.push('## New Variants', '', list(run.newVariants ?? [], (v) => `${escapeMarkdown(v.source)}: ${escapeMarkdown(v.name)} → \`${v.id}\` (Fingerprint \`${String(v.fingerprint).replace(/`/g, '')}\`)`, 100));
  lines.push('## Apps or versions left out by validation', '', list(run.dropped ?? [], (d) => `${escapeMarkdown(d.source)}: ${escapeMarkdown(d.name)}${d.versionsOnly ? ' (some versions)' : ''}: ${escapeMarkdown(d.problems.join('; '))}`));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}
