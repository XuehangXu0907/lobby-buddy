// Text cleanup shared by Riot ID parsing (player-search.js) and matching the
// names shown on custom lobby rows (slot-marks.js).

// Zero-width and bidirectional marks, and the byte order mark.
export const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

// No-break, en/em/thin and other fixed-width spaces, narrow and medium
// mathematical spaces, ideographic space.
export const ODD_SPACES = /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g

// A name ready to compare: invisible marks dropped, every run of spaces one
// plain space, trimmed, lower case (Riot names ignore case).
export function foldName(text) {
  return String(text == null ? '' : text)
    .replace(INVISIBLE, '')
    .replace(ODD_SPACES, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}
