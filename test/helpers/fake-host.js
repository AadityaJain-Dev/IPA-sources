// Test-only: a fake `fetch` serving byte ranges of in-memory files, behaving like GitHub release assets
// (explicit ranges only; a suffix range gets 501). Per-URL overrides simulate failures.
import { buildZip } from './zip-builder.js';
import { encodeBplist } from './bplist-builder.js';

/** A small IPA as a Buffer. */
export function makeIpa({ bundleID = 'com.example.app', minOS = '15.0', families = [1], version = '1.0', build = '1', libraries = [], extensions = [], binaryPlist = true, zip64 = false, prefixBytes = 0 } = {}) {
  const plist = { CFBundleIdentifier: bundleID, MinimumOSVersion: minOS, UIDeviceFamily: families, CFBundleShortVersionString: version, CFBundleVersion: build };
  const files = [
    { name: 'Payload/App.app/Info.plist', data: binaryPlist ? encodeBplist(plist) : xmlPlist(plist) },
    { name: 'Payload/App.app/App', data: 'binary' },
    ...libraries.map((name) => ({ name: `Payload/App.app/Frameworks/${name}`, data: 'lib', method: 0 })),
    ...extensions.map((name) => ({ name: `Payload/App.app/PlugIns/${name}.appex/Info.plist`, data: 'x' })),
  ];
  return buildZip(files, { zip64, prefix: Buffer.alloc(prefixBytes) });
}

function xmlPlist(plist) {
  const value = (v) => (Array.isArray(v) ? `<array>${v.map(value).join('')}</array>` : typeof v === 'number' ? `<integer>${v}</integer>` : `<string>${v}</string>`);
  const body = Object.entries(plist).map(([k, v]) => `<key>${k}</key>${value(v)}`).join('');
  return `<?xml version="1.0"?><plist version="1.0"><dict>${body}</dict></plist>`;
}

/**
 * files: { [url]: Buffer | ((request) => Response | Promise<Response> | undefined) }
 * A function override may return undefined to fall through to `serve` (given as request.serve).
 */
export function fakeFetch(files) {
  const requests = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const range = init.headers?.range ?? null;
    const request = { url, method, range };
    requests.push(request);
    if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
    const file = files[url];
    if (typeof file === 'function') {
      const response = await file({ ...request, serve: (buffer) => serve(buffer, method, range) });
      if (response) return response;
    }
    if (!Buffer.isBuffer(file)) return new Response('not found', { status: 404 });
    return serve(file, method, range);
  };
  fetch.requests = requests;
  return fetch;
}

export function serve(buffer, method, range) {
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-length': String(buffer.length) } });
  if (!range) return new Response(buffer, { status: 200, headers: { 'content-length': String(buffer.length) } });
  const match = /^bytes=(\d+)-(\d+)$/.exec(range);
  if (!match) return new Response('suffix ranges are not supported', { status: 501 });
  const start = Number(match[1]);
  const end = Math.min(Number(match[2]), buffer.length - 1);
  if (start >= buffer.length) return new Response('', { status: 416 });
  return new Response(buffer.subarray(start, end + 1), {
    status: 206,
    headers: { 'content-range': `bytes ${start}-${end}/${buffer.length}`, 'content-length': String(end - start + 1) },
  });
}

/** A clock whose sleeps finish at once but move virtual time forward. */
export function fakeClock(start = Date.parse('2026-12-22T00:00:00Z')) {
  const clock = {
    t: start,
    now: () => clock.t,
    sleep: async (ms) => {
      const target = clock.t + ms;
      await new Promise((resolve) => setImmediate(resolve));
      clock.t = Math.max(clock.t, target);
    },
  };
  return clock;
}
