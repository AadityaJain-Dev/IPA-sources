// `--part i/n` (spec "Local seed run"): a seed split over `n` computers. The part of an IPA or of a pass key comes
// from the same hash as the facts store's files, so every computer puts it in the same part and no two read it.
import { factsHash } from './facts-store.js';

export const MAX_PARTS = 16;

export class PartError extends Error {}

/** `--part`'s value as { index, count }: `count` from 2 to 16, `index` from 1 to `count`. */
export function parsePart(text) {
  const match = /^([1-9]\d?)\/([1-9]\d?)$/.exec(text);
  const [index, count] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  if (count < 2 || count > MAX_PARTS || index > count) {
    throw new PartError(`--part must be i/n, such as 1/2: n computers from 2 to ${MAX_PARTS}, and i this computer's number from 1 to n. Got "${text}".`);
  }
  return { index, count };
}

/** Which of `count` parts a download URL (by its Facts key) or a pass key is in, from 1 to `count`. */
export const partOf = (key, count) => (Number.parseInt(factsHash(key).slice(0, 8), 16) % count) + 1;

/** Whether `key` is in `part`; every key is when there is no part. */
export const inPart = (key, part) => !part || partOf(key, part.count) === part.index;

/** A part as messages and reports name it. */
export const partName = ({ index, count }) => `part ${index} of ${count}`;

/** A part as a command takes it. */
export const partFlag = ({ index, count }) => `--part ${index}/${count}`;
