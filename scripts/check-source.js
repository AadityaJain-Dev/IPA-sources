// npm run source:check: see src/source-check.js and docs/design.md "source:check".
import { main } from '../src/source-check.js';

process.exitCode = await main(process.argv.slice(2));
