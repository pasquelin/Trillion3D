import assert from 'node:assert/strict'
import test from 'node:test'
import { DIGIT_GLYPH_BITS, glyphBits, textSegments } from './debugFont.ts'

/** The segments of `text` at cell size 1 from the origin. */
const segmentsOf = (text: string) => {
  const found: number[][] = []
  textSegments(text, 0, 0, 1, (x0, y0, x1, y1) => found.push([x0, y0, x1, y1]))
  return found
}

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
  const end = { x: 0, y: 0 }
  textSegments('AB\nC', 10, 20, 2, () => {}, end)
  // A character is four cells and a line seven, the cells two pixels.
  assert.equal(end.x, 10 + 4 * 2)
  assert.equal(end.y, 20 + 7 * 2)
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
  const end = { x: 0, y: 0 }
  textSegments('A\u{1F600}B', 0, 0, 1, () => {}, end)
  assert.equal(end.x, 3 * 4, 'the pair one character')
  textSegments('A\uD800B', 0, 0, 1, () => {}, end)
  assert.equal(end.x, 3 * 4, 'a lone surrogate one character')
  assert.equal(segmentsOf('A\u{1F600}B').length, segmentsOf('AB').length, 'drawn as a space')
})
