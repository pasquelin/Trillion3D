import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FNV1A_BASIS, fnv1a, fnv1aStep, textWord } from './textHash.ts'

test("fnv1a is FNV-1a's 32 bits, over a text's UTF-16 code units", () => {
  // The published FNV-1a vectors, whose bytes are these code units.
  assert.equal(fnv1a(''), 0x811c9dc5)
  assert.equal(fnv1a('a'), 0xe40c292c)
  assert.equal(fnv1a('foobar'), 0xbf9cf968)
  // A unit past a byte is folded whole: the euro sign is one unit, 0x20ac.
  assert.equal(fnv1a('€'), fnv1aStep(FNV1A_BASIS, 0x20ac) >>> 0)
  assert.notEqual(fnv1a('€'), fnv1a('¬'), 'not its low byte alone')
})

test('a text word is sixty-four bits: two texts FNV-1a gives one hash keep two words', () => {
  // A published FNV-1a collision: what a device keeping shaders by 32 bits would serve for another.
  assert.equal(fnv1a('costarring'), fnv1a('liquid'))
  assert.notEqual(textWord('costarring'), textWord('liquid'))
  assert.match(textWord(''), /^[0-9a-z]{14}$/, 'two lanes of seven base-36 digits')
  assert.equal(textWord('liquid'), textWord('liquid'))
})
