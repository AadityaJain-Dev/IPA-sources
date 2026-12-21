// Replacing a file on Windows can fail for a moment while antivirus or the search indexer has it open.
import { renameSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Moves `temporary` over `target`, retrying briefly; as a last resort writes the content in place. */
export function replaceFile(temporary, target) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      renameSync(temporary, target);
      return;
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      pause(50 * 2 ** attempt);
    }
  }
  writeFileSync(target, readFileSync(temporary));
  rmSync(temporary, { force: true });
}
