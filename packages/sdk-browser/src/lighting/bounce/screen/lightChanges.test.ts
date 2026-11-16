// The lights that changed since a view's last image (#1598, `lightChanges.ts`), the host's half of the image's light changes: a light moved,
// turned, recoloured, switched on or off hands its reach now and before to the list the stages mark their hits by; a light whose words the
// light it gives depends on are the same hands nothing, whatever its shadow slot or the view's drawn bit; an epoch the view kept reads none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromF32Bits } from '../../../../../math/src/float/bits.ts'
import {
  LIGHT_KIND,
  LIGHT_KIND_MARKER,
  LIGHT_UNDRAWN_SHIFT,
  SCENE_LIGHT_FLOATS,
  SCENE_LIGHT_HEADER_FLOATS,
} from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_FIELD, NO_CONE } from '../../../../../sdk-core/src/scene/light/fields.ts'
import { CHANGED_REGIONS, changedLights, keptLights } from './lightChanges.ts'

type Light = {
  rank?: number
  at?: number[]
  range?: number
  cone?: number
  slot?: number
  drawn?: boolean
}

/** The store's packed records of `lights`: each its point, range, direction straight down, cone, kind word, shadow slot. */
function packedOf(lights: readonly Light[]) {
  const packed = new Float32Array(SCENE_LIGHT_HEADER_FLOATS + lights.length * SCENE_LIGHT_FLOATS)
  lights.forEach(
    (
      { rank = LIGHT_KIND.point, at = [0, 4, 0], range = 10, cone = 0.5, slot = 0, drawn = true },
      i,
    ) => {
      const base = SCENE_LIGHT_HEADER_FLOATS + i * SCENE_LIGHT_FLOATS
      packed.set(at, base)
      packed[base + LIGHT_FIELD.range] = range
      packed.set([1, 1, 1, 3], base + LIGHT_FIELD.color)
      packed.set([0, -1, 0, cone], base + LIGHT_FIELD.direction)
      packed[base + LIGHT_FIELD.kind] = fromF32Bits(
        LIGHT_KIND_MARKER | rank | (drawn ? 0 : 2 ** LIGHT_UNDRAWN_SHIFT),
      )
      packed[base + LIGHT_FIELD.shadowSlice] = slot
    },
  )
  return packed
}

/** The regions the view hands this image over `lights` at `epoch`, after `before` at the epoch before (none: the first image). */
function handed(lights: readonly Light[], before?: readonly Light[], epoch = 2) {
  const kept = keptLights()
  if (before) changedLights(kept, packedOf(before), before.length, epoch - 1)
  const words = changedLights(kept, packedOf(lights), lights.length, epoch)
  const head = new Uint32Array(kept.words.buffer, 0, 2)
  const regions = Array.from({ length: head[0]! }, (_, r) => [
    ...kept.words.subarray(4 + r * 8, 12 + r * 8),
  ])
  return { every: head[1] === 1, regions, words }
}

test('a lamp that moved hands its reach where it stood and where it stands; one unchanged hands nothing', () => {
  const moved = handed([{ at: [1, 4, 0] }, { at: [9, 9, 9] }], [{}, { at: [9, 9, 9] }])
  assert.equal(moved.every, false)
  assert.deepEqual(moved.regions, [
    [1, 4, 0, -10, 0, -1, 0, NO_CONE],
    [0, 4, 0, -10, 0, -1, 0, NO_CONE],
  ])
  assert.equal(moved.words, 4 + 2 * 8, 'the head and its two regions')
  const still = handed([{}, { at: [9, 9, 9] }], [{}, { at: [9, 9, 9] }])
  assert.deepEqual([still.every, still.regions, still.words], [false, [], 4])
})

test('a spot hands its cone; a light switched on its reach now, one switched off its reach before', () => {
  const spot = handed(
    [{ rank: LIGHT_KIND.spot, cone: 0.5, at: [0, 3, 0] }],
    [{ rank: LIGHT_KIND.spot, cone: 0.5 }],
  )
  assert.equal(spot.regions[0]![7], 0.5)
  assert.deepEqual(handed([{}, { at: [5, 1, 0] }], [{}]).regions, [
    [5, 1, 0, -10, 0, -1, 0, NO_CONE],
  ])
  assert.deepEqual(handed([{}], [{}, { at: [5, 1, 0] }]).regions, [
    [5, 1, 0, -10, 0, -1, 0, NO_CONE],
  ])
})

test('its shadow slot or the bit the view sets where it leaves it out change nothing of its light', () => {
  assert.deepEqual(handed([{ slot: 3 }], [{ slot: 1 }]).regions, [])
  assert.deepEqual(handed([{ drawn: false }], [{}]).regions, [])
})

test('a sun that changed, or more regions than the list holds, mark every point', () => {
  const sun = { rank: LIGHT_KIND.directional, cone: 0 }
  assert.equal(handed([{ ...sun, at: [0, 1, 0] }], [sun]).every, true)
  const many = Array.from({ length: CHANGED_REGIONS }, (_, i) => ({ at: [i, 4, 0] }))
  const flood = handed(
    many,
    Array.from({ length: CHANGED_REGIONS }, (_, i) => ({ at: [i, 5, 0] })),
  )
  assert.equal(flood.every, true)
  assert.equal(flood.regions.length, CHANGED_REGIONS)
})

test('an epoch the view kept reads no light; the first image finds every light new', () => {
  const kept = keptLights()
  const packed = packedOf([{}])
  changedLights(kept, packed, 1, 7)
  packed[SCENE_LIGHT_HEADER_FLOATS] = 3
  assert.equal(changedLights(kept, packed, 1, 7), 4, 'the store said nothing moved')
  assert.equal(new Uint32Array(kept.words.buffer, 0, 1)[0], 0)
  assert.equal(handed([{}]).regions.length, 1, 'no light before: its reach now')
})
