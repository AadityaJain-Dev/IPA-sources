// Writes the index page into the site folder: index.html, its stylesheet (compiled here by Tailwind), its two
// scripts and its favicon.
import { execFile } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { renderIndexHTML } from './page.js';
import { iconFile } from './lucide.js';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));

/** Compiles page.css into `out` with only the Tailwind classes the page uses. */
async function compileStyles(out) {
  const cli = join(dirname(require.resolve('@tailwindcss/cli/package.json')), 'dist', 'index.mjs');
  await promisify(execFile)(process.execPath, [cli, '--input', join(HERE, 'page.css'), '--output', out, '--minify'], { cwd: HERE });
}

export async function writePage(site, index) {
  writeFileSync(join(site, 'index.html'), renderIndexHTML(index));
  copyFileSync(join(HERE, 'client.js'), join(site, 'app.js'));
  copyFileSync(join(HERE, 'logic.js'), join(site, 'logic.js'));
  writeFileSync(join(site, 'favicon.svg'), iconFile('package-open', '#4f46e5'));
  await compileStyles(join(site, 'styles.css'));
}
