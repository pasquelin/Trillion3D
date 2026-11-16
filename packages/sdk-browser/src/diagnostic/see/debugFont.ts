/**
 * THE LETTERS OF THE DEBUG VIEWS' TEXT, drawn as lines: a glyph is five rows of three cells, each run of
 * lit cells in a row one horizontal segment. The text of the views is figures and short words (names of the
 * strands' components, counts, sizes): capitals, digits and a few marks. A lower-case letter is drawn as its
 * capital; a character with no glyph, as a space.
 */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  ' ': ['...', '...', '...', '...', '...'],
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  N: ['##.', '#.#', '#.#', '#.#', '#.#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '##.', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  W: ['#.#', '#.#', '###', '###', '#.#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  ':': ['...', '.#.', '...', '.#.', '...'],
  '.': ['...', '...', '...', '...', '.#.'],
  ',': ['...', '...', '...', '.#.', '#..'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '-': ['...', '...', '###', '...', '...'],
  '=': ['...', '###', '...', '###', '...'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'],
  '(': ['.#.', '#..', '#..', '#..', '.#.'],
  ')': ['.#.', '..#', '..#', '..#', '.#.'],
}

/** The glyph `char` is drawn with: its capital's, a space's where it has none. */
const glyphOf = (char: string) => GLYPHS[char.toUpperCase()] ?? GLYPHS[' ']!

/** Cells a glyph is wide and tall, and the cells from one character to the next and one row of text to the next. */
export const FONT_CELLS = { width: 3, height: 5, advance: 4, line: 7 } as const

/** The glyphs of the digits 0 to 9, a word each for a shader to draw them from: bit `row * 3 + cell` set where the glyph is lit. */
export const DIGIT_GLYPH_BITS: readonly number[] = Array.from({ length: 10 }, (_, digit) =>
  glyphBits(String(digit)),
)

/** The segments of the glyph of `char` as runs of lit cells, three numbers each: the row, and the
 *  first and last cell. */
function runsOf(char: string) {
  const runs: number[] = []
  glyphOf(char).forEach((cells, row) => {
    for (let at = 0; at < cells.length; at++) {
      if (cells[at] !== '#') continue
      let end = at
      while (cells[end + 1] === '#') end++
      runs.push(row, at, end)
      at = end
    }
  })
  return runs
}

/** The runs of the characters of the first 128 code points, made once, by code point. */
const ASCII_RUNS: readonly (readonly number[])[] = Array.from({ length: 128 }, (_, code) =>
  runsOf(String.fromCharCode(code)),
)
/** The runs of the other characters drawn so far, made at their first drawing, by code point. */
const OTHER_RUNS = new Map<number, readonly number[]>()

/**
 * The segments of the glyph of the character of code point `code` as runs of lit cells, three
 * numbers each — the row, and the first and last cell —, as `DebugLines.text` draws them: a run
 * from the middle of its first cell to the middle of its last. Made once a character and kept: a
 * text drawn at every image makes none.
 */
export function glyphRuns(code: number): readonly number[] {
  if (code < 128) return ASCII_RUNS[code]!
  let runs = OTHER_RUNS.get(code)
  if (!runs) OTHER_RUNS.set(code, (runs = runsOf(String.fromCodePoint(code))))
  return runs
}

/** The lit cells of the glyph of `char` as the bits of a word: the cell of row `r` and column `c` is bit `r * 3 + c`. */
export function glyphBits(char: string) {
  let bits = 0
  glyphOf(char).forEach((cells, row) => {
    for (let at = 0; at < cells.length; at++) if (cells[at] === '#') bits |= 1 << (row * 3 + at)
  })
  return bits
}
