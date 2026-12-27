// Replacing a file on Windows can fail for a moment while antivirus or the search indexer has it open.
import { renameSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const isHeld = (error) => ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);

/** Renames a file or folder, waiting a little while something holds it; throws if it stays held. */
export function renameRetrying(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!isHeld(error) || attempt === 5) throw error;
      pause(50 * 2 ** attempt);
    }
  }
}

/** Moves `temporary` over `target`, retrying briefly; as a last resort writes the content in place. */
export function replaceFile(temporary, target) {
  try {
    renameRetrying(temporary, target);
  } catch (error) {
    if (!isHeld(error)) throw error;
    writeFileSync(target, readFileSync(temporary));
    rmSync(temporary, { force: true });
  }
}
