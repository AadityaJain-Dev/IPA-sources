import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { downloadOrigin, loadSources, classifyEntries, orderedSources, feedSources, developerSlug, SourcesError, UNCLASSIFIED } from '../src/sources.js';
import { slugify } from '../src/text.js';

const fixture = JSON.parse(await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8'));

test('slugify strips accents, case and punctuation', () => {
  assert.equal(slugify('Lãng Khách🇻🇳'), 'lang-khach');
  assert.equal(slugify("binnichtaktiv's iPA Library"), 'binnichtaktiv-s-ipa-library');
  assert.equal(slugify('@ipa_dark'), 'ipa-dark');
  assert.equal(slugify('!!!'), '');
  assert.equal(slugify('abc-def-ghi', { maxLength: 5 }), 'abc-d');
  assert.equal(slugify('abc-def', { maxLength: 4 }), 'abc');
});

test('downloadOrigin recognises fastsign Telegram proxies, GitHub repos and other hosts', () => {
  assert.equal(downloadOrigin('https://fastsign.dev/d/9esg0fvt/ipavault/2036-YouTube.ipa'), 'telegram:ipavault');
  assert.equal(downloadOrigin('https://fastsign.dev/ios/builds/FastSign-1.1-9.ipa'), 'host:fastsign.dev');
  assert.equal(
    downloadOrigin('https://github.com/Neoncat-OG/TrollStore-IPAs/releases/download/x/y.ipa'),
    'github:neoncat-og/trollstore-ipas',
  );
  assert.equal(downloadOrigin('https://Repo.BallerMC.com/tubevault/a.ipa'), 'host:repo.ballermc.com');
  assert.equal(downloadOrigin('not a url'), null);
  assert.equal(downloadOrigin(undefined), null);
});

const sourcesFile = {
  sources: [
    { slug: 'ipavault', name: '@ipavault', kind: 'telegram', match: [{ telegram: 'ipavault' }] },
    { slug: 'apptesters', name: 'AppTesters IPA Repo', kind: 'repository', match: [{ github: 'apptesters-org/AppTesters_Repo' }] },
    { slug: 'tubevault', name: 'TubeVault', kind: 'repository', match: [{ host: 'repo.ballermc.com' }] },
  ],
};

test('loadSources indexes match rules case-insensitively', () => {
  const sources = loadSources(sourcesFile);
  assert.equal(sources.byOrigin.get('github:apptesters-org/apptesters_repo').slug, 'apptesters');
  assert.equal(sources.bySlug.get('tubevault').name, 'TubeVault');
  assert.equal(sources.bySlug.get('unclassified'), UNCLASSIFIED);
});

for (const [label, mutate, message] of [
  ['duplicate slugs', (f) => f.sources.push({ ...f.sources[0], match: [{ host: 'a.example' }] }), /used twice/],
  ['a bad slug', (f) => (f.sources[0].slug = 'Bad Slug'), /slug/],
  ['the reserved slug', (f) => (f.sources[0].slug = 'unclassified'), /reserved/],
  ['a slug in the Developer Source space', (f) => (f.sources[0].slug = 'github-someone'), /reserved for Developer Sources/],
  ['an unknown kind', (f) => (f.sources[0].kind = 'forum'), /kind/],
  ['a rule shared by two Sources', (f) => f.sources[1].match.push({ telegram: 'IPAVAULT' }), /matches both/],
  ['a rule with two keys', (f) => (f.sources[0].match = [{ telegram: 'a', host: 'b' }]), /exactly one/],
  ['a Source without rules', (f) => (f.sources[0].match = []), /at least one/],
  ['a missing name', (f) => delete f.sources[0].name, /name/],
  ['an iconFrom of an unknown form', (f) => (f.sources[0].iconFrom = { favicon: 'https://a.example/i.png' }), /iconFrom/],
  ['an iconFrom with two forms', (f) => (f.sources[0].iconFrom = { telegram: 'a', github: 'b' }), /iconFrom/],
  ['an iconFrom image that is not https', (f) => (f.sources[0].iconFrom = { image: 'http://a.example/i.png' }), /https/],
  ['an iconFrom catalog that is not a URL', (f) => (f.sources[0].iconFrom = { catalog: 'repo.json' }), /https/],
  ['an iconFrom with an empty Telegram handle', (f) => (f.sources[0].iconFrom = { telegram: '  ' }), /non-empty/],
  ['an iconFrom whose GitHub owner is not text', (f) => (f.sources[0].iconFrom = { github: 7 }), /non-empty/],
]) {
  test(`loadSources rejects ${label}`, () => {
    const file = structuredClone(sourcesFile);
    mutate(file);
    assert.throws(() => loadSources(file), (error) => error instanceof SourcesError && message.test(error.message));
  });
}

test('loadSources rejects a variantOverrides key, naming the file the overrides moved to', () => {
  for (const variantOverrides of [[], [{ source: 'ipavault', split: ['https://a.example/a.ipa'], as: 'Lite' }]]) {
    assert.throws(() => loadSources({ ...sourcesFile, variantOverrides }), (error) => error instanceof SourcesError && /variant-overrides\.json/.test(error.message));
  }
});

test('loadSources accepts each form of iconFrom', () => {
  for (const iconFrom of [
    { catalog: 'https://a.example/repo.json' },
    { telegram: 'ipavault' },
    { image: 'https://a.example/icon.png' },
    { github: 'Randomblock1' },
  ]) {
    const file = structuredClone(sourcesFile);
    file.sources[0].iconFrom = iconFrom;
    assert.deepEqual(loadSources(file).bySlug.get('ipavault').iconFrom, iconFrom);
  }
});

test('classifyEntries assigns Entries to Sources, own GitHub releases to Developer Sources, and the rest to Unclassified', () => {
  const { bySlug, unknownOrigins, developers } = classifyEntries(fixture.apps, loadSources(sourcesFile));
  assert.equal(bySlug.get('ipavault').length, 4);
  assert.equal(bySlug.get('apptesters').length, 3);
  assert.equal(bySlug.get('tubevault').length, 2);
  // UTM links to its own GitHub releases, so it gets the Developer Source of utmapp.
  assert.equal(bySlug.get('github-utmapp').length, 1);
  assert.deepEqual(developers.get('github-utmapp'), {
    slug: 'github-utmapp',
    name: 'osy (utmapp)',
    kind: 'developer',
    match: [],
    owner: 'utmapp',
    website: 'https://github.com/utmapp',
  });
  // FastSign, kamohacks (2) and cypwn match no rule in this small mapping.
  assert.equal(bySlug.get('unclassified').length, 4);
  assert.deepEqual(Object.fromEntries(unknownOrigins), {
    'host:fastsign.dev': 1,
    'telegram:kamohacks': 2,
    'host:ipa.cypwn.xyz': 1,
  });
});

const gh = (owner, repo, developerName) => ({ downloadURL: `https://github.com/${owner}/${repo}/releases/download/v1/a.ipa`, developerName });

test('a Developer Source is one per GitHub owner, named by its most common developerName', () => {
  const { bySlug, developers } = classifyEntries([
    gh('LiveContainer', 'LiveContainer', 'LiveContainer Team'),
    gh('livecontainer', 'SideStore-fork', 'khanhduytran0'),
    gh('LiveContainer', 'LiveContainer', 'LiveContainer Team'),
    gh('Provenance-Emu', 'Provenance', 'Provenance Emu'),
    gh('Provenance-Emu', 'iCube', 'Joe Mattiello'),
    gh('nobody', 'app', '  '),
  ], loadSources(sourcesFile));
  assert.equal(bySlug.get('github-livecontainer').length, 3, 'owner case does not matter');
  assert.equal(developers.get('github-livecontainer').name, 'LiveContainer Team');
  assert.equal(developers.get('github-provenance-emu').name, 'Provenance Emu', 'a tie goes to the name seen first');
  assert.equal(developers.get('github-nobody').name, 'nobody', 'no developerName: the owner');
  assert.equal(bySlug.get('unclassified'), undefined);
});

test('a developerName unlike its GitHub owner gets the owner added; one like it stays as it is', () => {
  const { developers } = classifyEntries([
    gh('raulsaeed', 'TikTok-BH', 'ByteDance'),
    gh('Provenance-Emu', 'Provenance', 'Provenance-EMU'),
    gh('LiveContainer', 'LiveContainer', 'LiveContainer Team'),
  ], loadSources(sourcesFile));
  assert.deepEqual([...developers.values()].map((d) => d.name), ['ByteDance (raulsaeed)', 'Provenance-EMU', 'LiveContainer Team']);
});

test('Developer Sources that share a name get their GitHub owner added', () => {
  const both = classifyEntries([gh('nekohasekai', 'a', 'nekohasekai'), gh('nekohasekai-labs', 'b', 'nekohasekai')], loadSources(sourcesFile));
  assert.deepEqual([...both.developers.values()].map((d) => d.name), ['nekohasekai', 'nekohasekai (nekohasekai-labs)']);
  const { developers } = classifyEntries([
    gh('hrydgard', 'ppsspp', 'Henrik Rydgård'),
    gh('quarksources', 'ppsspp', 'Henrik Rydgård'),
    gh('hugeBlack', 'GetMoreRam', 'hugeBlack'),
    gh('nearframe', 'OpenParsec', 'hugeblack'),
  ], loadSources(sourcesFile));
  assert.deepEqual([...developers.values()].map((d) => d.name), ['Henrik Rydgård (hrydgard)', 'Henrik Rydgård (quarksources)', 'hugeBlack', 'hugeblack (nearframe)']);
});

test('an owner whose repositories belong to exactly one Source goes to that Source', () => {
  const file = structuredClone(sourcesFile);
  file.sources.push(
    { slug: 'random-a', name: 'Random A', kind: 'repository', match: [{ github: 'Randomblock1/altstore' }] },
    { slug: 'random-b', name: 'Random B', kind: 'repository', match: [{ github: 'Randomblock1/randomsource' }] },
  );
  const { bySlug, developers } = classifyEntries([gh('apptesters-org', 'PPSSPP', 'Henrik Rydgård'), gh('randomblock1', 'app', 'Randomblock1')], loadSources(file));
  assert.equal(bySlug.get('apptesters').length, 1, 'another repository of the AppTesters owner');
  assert.deepEqual([...developers.keys()], ['github-randomblock1'], 'an owner shared by two Sources gets its own Developer Source');
});

test('a match rule in sources.json wins over the Developer Source', () => {
  const { bySlug, developers } = classifyEntries([gh('apptesters-org', 'AppTesters_Repo', 'Someone')], loadSources(sourcesFile));
  assert.equal(bySlug.get('apptesters').length, 1);
  assert.equal(developers.size, 0);
});

test('Developer Sources from earlier runs are kept, even with no Entries left', () => {
  const { developers } = classifyEntries([gh('utmapp', 'UTM', 'osy')], loadSources(sourcesFile), {
    knownDevelopers: [{ slug: 'github-gone', name: 'Gone Dev', kind: 'developer' }, { slug: 'github-utmapp', name: 'old name' }, { slug: 'ipavault', name: 'not a developer' }],
  });
  assert.deepEqual([...developers.keys()].sort(), ['github-gone', 'github-utmapp']);
  assert.equal(developers.get('github-gone').name, 'Gone Dev');
  assert.equal(developers.get('github-utmapp').name, 'osy (utmapp)', 'a name from today\'s Entries wins');
});

test('developerSlug and orderedSources', () => {
  assert.equal(developerSlug('Some_Owner'), 'github-some-owner');
  assert.equal(developerSlug('--'), null);
  const sources = loadSources(sourcesFile);
  const { developers } = classifyEntries([gh('zeta', 'a', 'zeta'), gh('alpha', 'a', 'Alpha')], sources);
  assert.deepEqual(orderedSources(sources, developers).map((s) => s.slug), ['apptesters', 'ipavault', 'tubevault', 'github-alpha', 'github-zeta', 'unclassified']);
});

test('Entries with an unreadable download link go to Unclassified under origin "invalid"', () => {
  const { bySlug, unknownOrigins } = classifyEntries([{ downloadURL: 'nope' }], loadSources(sourcesFile));
  assert.equal(bySlug.get('unclassified').length, 1);
  assert.equal(unknownOrigins.get('invalid'), 1);
});

test('the committed sources.json is valid', async () => {
  const file = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
  const sources = loadSources(file);
  assert.ok(sources.bySlug.size > 10);
});

test('every saved icon belongs to a Source with an iconFrom, and every iconFrom has one saved icon', async () => {
  const { sources } = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
  // A Source named only by a public feed takes its iconFrom from feeds.json, and may not have a saved icon yet.
  const feeds = JSON.parse(await readFile(new URL('../feeds.json', import.meta.url), 'utf8'));
  const fed = new Set(Object.keys(feeds).filter((slug) => feeds[slug] !== 'private' && !sources.some((source) => source.slug === slug)));
  const saved = (await readdir(new URL('../icons/', import.meta.url))).filter((file) => !fed.has(file.replace(/\.(png|jpg)$/, '')));
  // Only <slug>.png and <slug>.jpg are published, so any other file name is left over in this comparison.
  assert.deepEqual(
    saved.map((file) => file.replace(/\.(png|jpg)$/, '')).sort(),
    sources.filter((source) => source.iconFrom).map((source) => source.slug).sort(),
  );
});

test('sourceSlug comes after the Source rules and the Developer Sources, before Unclassified', () => {
  const at = (downloadURL, slug) => ({ downloadURL, slug });
  const entries = [
    at('https://fastsign.dev/d/1/ipavault/a.ipa', 'bridge'),
    at('https://github.com/someone/app/releases/download/1/a.ipa', 'bridge'),
    at('https://bridge.example/a.ipa', 'bridge'),
    at('https://gone.example/a.ipa', 'gone'),
    at('https://plain.example/a.ipa'),
  ];
  const { bySlug, unknownFeeds } = classifyEntries(entries, loadSources(sourcesFile), { sourceSlugOf: (e) => e.slug, feedSlugs: new Set(['bridge']) });
  assert.deepEqual([...bySlug].map(([slug, list]) => [slug, list.length]), [['ipavault', 1], ['github-someone', 1], ['bridge', 1], ['unclassified', 2]]);
  assert.deepEqual([...unknownFeeds], [['gone', 1]]);
});

test('feeds name the Sources sources.json does not have', () => {
  const sources = loadSources(sourcesFile);
  const feeds = [
    { slug: 'apptesters', url: 'https://apps.example/feed.json', known: true },
    { slug: 'named', url: 'https://named.example/feed.json', known: false },
    { slug: 'quiet', private: true, known: false },
  ];
  const results = [
    { input: 'feed:named', meta: { name: ' Named\nFeed ', website: 'https://named.example/' } },
    { input: 'feed:quiet', meta: { name: null, website: 'javascript:alert(1)' } },
  ];
  assert.deepEqual([...feedSources(feeds, sources, { results })], [
    ['named', { slug: 'named', name: 'Named Feed', kind: 'repository', match: [], website: 'https://named.example/', iconFrom: { catalog: 'https://named.example/feed.json' } }],
    ['quiet', { slug: 'quiet', name: 'quiet', kind: 'repository', match: [] }],
  ]);
  // A feed that gave no name this run keeps the one published before.
  assert.equal(feedSources(feeds, sources, { previousNames: new Map([['quiet', 'Quiet Apps']]) }).get('quiet').name, 'Quiet Apps');
});

test('named Sources from sources.json and feeds.json are sorted by slug together', () => {
  const sources = loadSources(sourcesFile);
  const fed = feedSources([{ slug: 'bravo', private: true }, { slug: 'zulu', private: true }], sources);
  const slugs = orderedSources(sources, new Map(), fed).map((s) => s.slug);
  assert.deepEqual(slugs, ['apptesters', 'bravo', 'ipavault', 'tubevault', 'zulu', 'unclassified']);
});
