// The record of an imprint holds its object's light groups in its flags word, stored, and nothing else of the word moves; its last
// word holds the clock its mesh imprints last moved at, and no other.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALL_LIGHT_GROUPS_MASK,
  DEFAULT_LIGHT_GROUPS_MASK,
  storedLightGroups,
} from '../../contracts/lightGroupsAbi.ts'
import {
  IMPRINT_CHANNELS_SHIFT,
  IMPRINT_MOVED_WORD,
  IMPRINT_WORDS,
  writeImprintWords,
} from './imprintRecords.ts'
import type { Imprint } from './imprintTypes.ts'

/** An imprint in the world's axes, looking along +x, in no atlas: the fields the record reads. */
const IMPRINT = {
  direction: 5,
  axes: [0, 2, 4],
  resBiasX: 2,
  resBiasY: 3,
  axisXFlipped: false,
  visible: true,
  origin: new Float64Array([1, 2, 3]),
  axisX: new Float64Array([1, 0, 0]),
  axisY: new Float64Array([0, 1, 0]),
  axisZ: new Float64Array([0, 0, 1]),
  box: new Float64Array([-1, -1, -1, 1, 1, 1]),
  mips: [],
  minResLevel: 255,
  maxResLevel: 0,
} as unknown as Imprint

const record = (imprint: Imprint | undefined, channels: number, movedAt = 0) => {
  const buffer = new ArrayBuffer(IMPRINT_WORDS * 4)
  const words = { f32: new Float32Array(buffer), u32: new Uint32Array(buffer) }
  words.u32.fill(0xffffffff)
  writeImprintWords(words, 0, imprint, channels, movedAt)
  return words.u32
}

const channelsOf = (flags: number) =>
  storedLightGroups((flags >>> IMPRINT_CHANNELS_SHIFT) & ALL_LIGHT_GROUPS_MASK)

test('the light groups of an imprint round-trip through the record, every mask', () => {
  for (let mask = 0; mask <= ALL_LIGHT_GROUPS_MASK; mask++)
    assert.equal(channelsOf(record(IMPRINT, mask)[3]), mask)
})

test('the default channels leave the channel bits of the flags word zero, so a word never written says the default', () => {
  const flags = record(IMPRINT, DEFAULT_LIGHT_GROUPS_MASK)[3]
  assert.equal((flags >>> IMPRINT_CHANNELS_SHIFT) & ALL_LIGHT_GROUPS_MASK, 0)
  assert.equal(channelsOf(0), DEFAULT_LIGHT_GROUPS_MASK)
})

test('the channels take bits 20 to 22 of the flags word and move none of its other fields', () => {
  const before = record(IMPRINT, DEFAULT_LIGHT_GROUPS_MASK)[3]
  const after = record(IMPRINT, 0b110)[3]
  const channelBits = ALL_LIGHT_GROUPS_MASK << IMPRINT_CHANNELS_SHIFT
  assert.equal(IMPRINT_CHANNELS_SHIFT, 20)
  assert.equal((before & ~channelBits) >>> 0, (after & ~channelBits) >>> 0)
  assert.equal(after & 0xff, 2)
  assert.equal((after >>> 8) & 0xff, 3)
  assert.equal((after >>> 16) & 0xf, 5)
})

test('an imprint that is not there is a zero record whatever the channels', () => {
  assert.ok(record(undefined, 0b110, 9).every((word) => word === 0))
})

test('the record’s last word is the clock its mesh imprints last moved at, 0 for imprints that never moved, and no other word follows it', () => {
  assert.equal(IMPRINT_MOVED_WORD, IMPRINT_WORDS - 1)
  assert.equal(record(IMPRINT, 0, 0)[IMPRINT_MOVED_WORD], 0)
  assert.equal(record(IMPRINT, 0, 4096)[IMPRINT_MOVED_WORD], 4096)
  const still = record(IMPRINT, 0b110, 0),
    moved = record(IMPRINT, 0b110, 4096)
  for (let word = 0; word < IMPRINT_MOVED_WORD; word++)
    assert.equal(moved[word], still[word], `word ${word}`)
})
