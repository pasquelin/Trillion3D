import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FNV1A_BASIS, fnv1a, fnv1aStep } from './textHash.ts'

test("fnv1a is FNV-1a's 32 bits, over a text's UTF-16 code units", () => {
  // The published FNV-1a vectors, whose bytes are these code units.
  assert.equal(fnv1a(''), 0x811c9dc5)
  assert.equal(fnv1a('a'), 0xe40c292c)
  assert.equal(fnv1a('foobar'), 0xbf9cf968)
  // A unit past a byte is folded whole: the euro sign is one unit, 0x20ac.
  assert.equal(fnv1a('€'), fnv1aStep(FNV1A_BASIS, 0x20ac) >>> 0)
  assert.notEqual(fnv1a('€'), fnv1a('¬'), 'not its low byte alone')
})
