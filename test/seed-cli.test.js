import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../src/cli.js';

test('seed --no-download makes no git call; without it the merge runs first', async () => {
  const missing = join(tmpdir(), 'no-such-aggregate.json'); // stops the seed right after the merge step
  let calls = 0;
  const download = () => { calls += 1; return { downloaded: 0, records: 0 }; };
  await main(['seed', '--no-download', '--aggregate', missing], { out: () => {}, err: () => {}, download });
  assert.equal(calls, 0);
  await main(['seed', '--aggregate', missing], { out: () => {}, err: () => {}, download });
  assert.equal(calls, 1);
});
