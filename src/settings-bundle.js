// The feature names of a tweak's Settings Bundle: the labels of its Root.plist, or without one the values of its
// English strings that read as feature names. See .scratch/ipa-reread/spec.md, "Separate passes".
//
// The text is third-party and may be shown to people, so every label is one clean, short line, and nothing here throws.

export const MAX_LABELS = 300;
const MAX_LABEL_LENGTH = 80;
/** Longer text is not looked at. */
const MAX_TEXT_LENGTH = 1000;
const MAX_FEATURE_WORDS = 6;

// One word with an underscore, such as HIDE_SHORTS: a key nobody translated.
const BARE_KEY = /^\S*_\S*$/;
// %@, %d, %ld, %.2f, %1$@ and the like. A space is not taken as a flag, so "100% volume" is no placeholder.
const PLACEHOLDER = /%(?:\d+\$)?[-+#0]*(?:\d+|\*)?(?:\.\d+)?(?:hh|h|ll|l|q|z|t|j|L)?[@diouxXfFeEgGaAcsSpCDU]/;
// Buttons, alert titles and page headings that are not features.
const INTERFACE_WORDS = new Set(
  [
    'ok', 'okay', 'yes', 'no', 'cancel', 'done', 'close', 'back', 'next', 'continue', 'confirm', 'dismiss',
    'later', 'not now', 'save', 'delete', 'remove', 'add', 'edit', 'open', 'apply', 'apply changes', 'reset',
    'reset settings', 'retry', 'restart', 'restart now', 'respring', 'copy', 'copied', 'share', 'search',
    'select', 'select all', 'clear', 'import', 'export', 'settings', 'options', 'general', 'other', 'default',
    'none', 'all', 'on', 'off', 'enable', 'enabled', 'disable', 'disabled', 'error', 'warning', 'alert',
    'notice', 'attention', 'important', 'success', 'failed', 'failure', 'loading', 'info', 'information',
    'about', 'more', 'version', 'language', 'developer', 'credits', 'support', 'donate',
  ],
);

/**
 * The labels of a PreferenceLoader-style Root.plist (as parsePlist returns it), in its order, without group
 * titles, blanks or repeats. A label that is a key is looked up in `strings`, a Map from parseStringsFile.
 */
export function settingsLabels(rootPlist, strings) {
  const items = Array.isArray(rootPlist?.items) ? rootPlist.items : [];
  const english = strings instanceof Map ? strings : new Map();
  return labelList(
    items.map((item) => {
      if (item?.cell === 'PSGroupCell') return null;
      const label = cleanLabel(english.get(item?.label) ?? item?.label);
      return label === null || BARE_KEY.test(label) ? null : label;
    }),
  );
}

/**
 * The feature names among a bundle's English strings (a Map from parseStringsFile), in the file's order: short
 * values that are not a sentence, a message with a placeholder or a common interface word.
 */
export function featureLabelsFromStrings(strings) {
  if (!(strings instanceof Map)) return [];
  return labelList([...strings.values()].map(featureName));
}

function featureName(value) {
  // Text over several lines is a message.
  if (typeof value !== 'string' || /[\n\r]/.test(value.trim())) return null;
  const label = cleanLabel(value);
  if (label === null || BARE_KEY.test(label) || !/\p{L}/u.test(label)) return null;
  if (label.split(' ').length > MAX_FEATURE_WORDS || /[.?!…]$/.test(label)) return null;
  if (PLACEHOLDER.test(label) || label.includes('://')) return null;
  return INTERFACE_WORDS.has(label.toLowerCase()) ? null : label;
}

/** The text as one line without control characters or a closing colon, or null when there is nothing to show. */
function cleanLabel(text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT_LENGTH) return null;
  const label = text
    // A lone surrogate would make a Store reject the whole Source File.
    .toWellFormed()
    // Control characters and direction overrides go; line breaks and tabs stay, as spaces.
    .replace(/(?!\s)[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ ?:$/, '');
  return label.length <= MAX_LABEL_LENGTH && /[\p{L}\p{N}]/u.test(label) ? label : null;
}

/** Drops nulls and repeats (whatever their case), keeping the first of each, up to MAX_LABELS. */
function labelList(labels) {
  const seen = new Map();
  for (const label of labels) {
    if (seen.size === MAX_LABELS) break;
    if (label !== null && !seen.has(label.toLowerCase())) seen.set(label.toLowerCase(), label);
  }
  return [...seen.values()];
}
