// The git-free file logic of the token monitor (see docs/design.md, Workflow): read the last log line,
// probe the current token, append one entry only when the token changed.
import { readFileSync, appendFileSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readCurrentToken, checkOldToken, nextLogEntry } from './token-probe.js';

export const LOG_FILE = 'token-log.jsonl';

/** The last readable entry of the log; unreadable lines are skipped. Null when there is none. */
export function readLastEntry(logDir) {
  const file = join(logDir, LOG_FILE);
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').split('\n').filter((line) => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const entry = JSON.parse(lines[i]);
      if (entry && typeof entry.token === 'string') return entry;
    } catch { /* corrupt line: look further back */ }
  }
  return null;
}

/** Returns { changed, entry, summary }. Throws only when the current token cannot be read. */
export async function runTokenCheck({ logDir, fetch, url, userAgent, now, timeoutMs }) {
  const last = readLastEntry(logDir);
  const current = await readCurrentToken({ fetch, url, userAgent, timeoutMs });
  const oldCheck = last && last.token !== current.token
    ? await checkOldToken({ fetch, sampleURL: current.sampleURL, previousToken: last.token, userAgent, timeoutMs })
    : null;
  const entry = nextLogEntry(last, current, oldCheck, now);
  if (!entry) return { changed: false, entry: null, summary: `unchanged since ${last.seenAt.slice(0, 10)}` };
  mkdirSync(logDir, { recursive: true });
  const file = join(logDir, LOG_FILE);
  const lead = existsSync(file) && statSync(file).size > 0 && !readFileSync(file, 'utf8').endsWith('\n') ? '\n' : '';
  appendFileSync(file, lead + JSON.stringify(entry) + '\n');
  const old = entry.oldToken ? `; old token answered ${entry.oldToken.status ?? 'no response'}` : '';
  const after = entry.intervalMinutes === null ? '' : ` after ${entry.intervalMinutes} min`;
  return { changed: true, entry, summary: `changed: ${entry.previousToken ?? 'none'} -> ${entry.token}${after}${old}` };
}
