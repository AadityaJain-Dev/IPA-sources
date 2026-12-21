#!/usr/bin/env node
// Entry point for `npm run build`, `npm run seed` and `npm run seed:upload`.
import { pathToFileURL } from 'node:url';

export const HELP = `ipa-sources: split Alan's Gigantic Repo into one source per Source

Usage: node src/cli.js <command> [options]

Commands:
  build         Fetch the Aggregate Repo, inspect new IPAs (up to the per-run limit)
                and write every Source File, index.html and index.json.
  seed          First-time run: inspect every IPA with no per-run limit. Resumable:
                run it again after any interruption and it continues.
  seed-upload   Push the seed results to the publish branch's _state/ folder.

Options:
  -h, --help    Show this help.
`;

const COMMANDS = {
  build: async () => notImplemented('build', '09'),
  seed: async () => notImplemented('seed', '09'),
  'seed-upload': async () => notImplemented('seed-upload', '09'),
};

function notImplemented(command, ticket) {
  console.error(`"${command}" is not implemented yet (ticket ${ticket}).`);
  return 1;
}

/** Runs the CLI and returns the exit code. */
export async function main(argv, { out = console.log, err = console.error } = {}) {
  const [command, ...rest] = argv;
  if (!command || command === '-h' || command === '--help' || rest.includes('--help')) {
    out(HELP);
    return command ? 0 : 1;
  }
  const run = COMMANDS[command];
  if (!run) {
    err(`Unknown command "${command}".\n`);
    err(HELP);
    return 1;
  }
  return run(rest);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
