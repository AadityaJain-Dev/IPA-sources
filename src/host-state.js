// Download hosts found unreachable from this network, kept between runs (spec "Failure handling").
// The file lives next to the facts store; seed-upload never uploads it, as reachability depends on the network.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { replaceFile } from './fs-safe.js';

export const HOSTS_FILE = 'hosts.json';

/** Reads the host state: Map host → { reason, since, nextCheckAt }. A missing or broken file is an empty state. */
export function loadHostState(path) {
  if (!existsSync(path)) return new Map();
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return new Map(Object.entries(data?.unreachable ?? {}).filter(([, r]) => r && !Number.isNaN(Date.parse(r.nextCheckAt))));
  } catch {
    return new Map();
  }
}

export function saveHostState(path, state) {
  const sorted = Object.fromEntries([...state].sort(([a], [b]) => a.localeCompare(b)));
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ unreachable: sorted }, null, 2)}\n`);
  replaceFile(temporary, path);
}

/** A check that the internet works: any HTTP answer from `url` counts. */
export function internetCheck(url, { fetch, userAgent, timeoutMs = 15_000 }) {
  return async () => {
    try {
      await fetch(url, { method: 'HEAD', headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(timeoutMs) });
      return true;
    } catch {
      return false;
    }
  };
}
