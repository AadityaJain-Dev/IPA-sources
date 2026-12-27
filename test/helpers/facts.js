// Reading a facts store folder in tests, without going through the store's own reader.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Every line of every file in the store folder, in file order. */
export const storeLines = (dir) => readdirSync(dir).sort().flatMap((name) => readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean));
