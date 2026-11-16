import assert from 'node:assert/strict'
import test from 'node:test'
import { DIGIT_GLYPH_BITS, glyphBits } from './debugFont.ts'
import { createDebugLines, DEBUG_LINE_FLOATS } from './debugLines.ts'

/** The segments (`x0`, `y0`, `x1`, `y1`) of `text` a view's lines draw at cell size 1 from the
 *  origin (`DebugLines.text`). */
const segmentsOf = (text: string) => {
  const lines = createDebugLines()
  lines.begin([0, 0, 0])
  lines.text(text, 0, 0, 0, 1)
  return Array.from({ length: lines.count }, (_, line) => {
    const at = line * DEBUG_LINE_FLOATS
    return [at, at + 1, at + 4, at + 5].map((word) => lines.data[word]!)
  })
}

/** `segments` moved by (`dx`, `dy`). */
const moved = (segments: number[][], dx: number, dy: number) =>
  segments.map(([x0, y0, x1, y1]) => [x0! + dx, y0! + dy, x1! + dx, y1! + dy])

test('every glyph is five rows of three cells and differs from the others', () => {
  const seen = new Map<string, string>()
  for (const char of ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ:.,/-%()') {
    const key = JSON.stringify(segmentsOf(char))
    if (char !== ' ') assert.notEqual(key, '[]', char)
    assert.equal(seen.get(key), undefined, `${char} equals ${seen.get(key)}`)
    seen.set(key, char)
  }
})

test('a run of lit cells is one segment from the middle of its first cell to the middle of its last', () => {
  assert.deepEqual(segmentsOf('-'), [[0.5, 2.5, 2.5, 2.5]])
  assert.deepEqual(segmentsOf('T')[0], [0.5, 0.5, 2.5, 0.5])
})

test('a character advances the pen and a new line goes down', () => {
  // A character is four cells and a line seven.
  assert.deepEqual(segmentsOf('AB\nC'), [
    ...segmentsOf('A'),
    ...moved(segmentsOf('B'), 4, 0),
    ...moved(segmentsOf('C'), 0, 7),
  ])
  assert.deepEqual(segmentsOf('a'), segmentsOf('A'))
  assert.deepEqual(segmentsOf('~'), [])
})

test("a digit's word for a shader is its glyph's lit cells, bit `row * 3 + cell`", () => {
  // 0: every cell but the middle column's three inner rows; 1: its stem, its foot and its flag; 7.
  assert.deepEqual(
    [DIGIT_GLYPH_BITS[0], DIGIT_GLYPH_BITS[1], DIGIT_GLYPH_BITS[7]],
    [31599, 29850, 9383],
  )
  assert.deepEqual(
    DIGIT_GLYPH_BITS,
    [...'0123456789'].map((digit) => glyphBits(digit)),
    "each the very word of its glyph's",
  )
})

test('a text is read by code point, as its iteration reads it: a pair of surrogates one character, a lone one its own', () => {
  assert.deepEqual(segmentsOf('A\u{1F600}B'), segmentsOf('A B'), 'the pair one character, a space')
  assert.deepEqual(segmentsOf('A\uD800B'), segmentsOf('A B'), 'a lone surrogate one character')
})
