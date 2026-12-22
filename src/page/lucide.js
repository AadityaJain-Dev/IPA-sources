// Icons from the lucide-static package, written into the page as inline SVG.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const bodies = new Map();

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

const svg = (content) => `<svg class="icon" ${open} aria-hidden="true">${content}</svg>`;

export const icon = (name) => svg(body(name));

/**
 * For the icons the table repeats on every row. Returns the hidden <svg> holding one <symbol> each, and an `icon`
 * for this one page which refers to those with <use>. Nothing is remembered between pages.
 */
export function sprite(names) {
  const shared = new Set(names);
  const symbols = [...shared].map((name) => `<symbol id="i-${name}" viewBox="0 0 24 24">${body(name)}</symbol>`).join('');
  return {
    symbols: `<svg xmlns="http://www.w3.org/2000/svg" class="sprite" aria-hidden="true">${symbols}</svg>`,
    icon: (name) => (shared.has(name) ? svg(`<use href="#i-${name}"/>`) : icon(name)),
  };
}

/** A whole icon as a file of its own (the favicon). */
export function iconFile(name, colour) {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${open.replace('currentColor', colour)}>${body(name)}</svg>\n`;
}
