// Icons from the lucide-static package, written into the page as inline SVG.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const bodies = new Map();
/** Icons the table repeats on every row: one <symbol> each, referenced with <use>. */
const shared = new Set();

/** The shapes inside an icon's <svg>. */
function body(name) {
  if (!bodies.has(name)) {
    const folder = dirname(require.resolve('lucide-static/package.json'));
    const svg = readFileSync(join(folder, 'icons', `${name}.svg`), 'utf8');
    bodies.set(name, svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>')).replace(/\s*\n\s*/g, ''));
  }
  return bodies.get(name);
}

const open = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

export function icon(name) {
  return `<svg class="icon" ${open} aria-hidden="true">${shared.has(name) ? `<use href="#i-${name}"/>` : body(name)}</svg>`;
}

/** The hidden <svg> of shared symbols; `icon` refers to these names from here on. */
export function sprite(names) {
  for (const name of names) shared.add(name);
  return `<svg xmlns="http://www.w3.org/2000/svg" class="sprite" aria-hidden="true">${[...new Set(names)].map((name) => `<symbol id="i-${name}" viewBox="0 0 24 24">${body(name)}</symbol>`).join('')}</svg>`;
}

/** A whole icon as a file of its own (the favicon). */
export function iconFile(name, colour) {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${open.replace('currentColor', colour)}>${body(name)}</svg>\n`;
}
