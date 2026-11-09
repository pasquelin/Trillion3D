import test from 'node:test'
import assert from 'node:assert/strict'
import { givenMoves, readGivenInput, type CharacterControlInput } from './characterGiven.ts'
import type { CharacterMode } from '../../../../sdk-core/src/collision/characterModes.ts'

/** The body's input from `given`, the head level and facing −z, in `mode`, rounded. */
function read(given: CharacterControlInput, mode: CharacterMode = 'walking', pitch = 0) {
  const input = { wishX: 0, wishY: 0, wishZ: 0, jump: false, crouch: false }
  const orientation = Float64Array.of(Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2))
  readGivenInput(input, given, orientation, mode, 0)
  const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0
  return [round(input.wishX), round(input.wishY), round(input.wishZ), input.jump, input.crouch] as [
    number,
    number,
    number,
    boolean,
    boolean,
  ]
}

test('on a floor the stick and the world’s wish add, cut to a length of 1; nothing rises', () => {
  assert.deepEqual(read({ forward: 0.5 }), [0, 0, -0.5, false, false])
  assert.deepEqual(read({ right: -0.25, wishZ: 0.5 }), [-0.25, 0, 0.5, false, false])
  assert.deepEqual(read({ forward: 1, wishX: 1, up: 1 }), [0.707107, 0, -0.707107, false, false])
  assert.deepEqual(read({ forward: NaN, right: Infinity, jump: true }), [0, 0, 0, true, false])
})

test('in a fluid the stick takes the head’s pitch, `up` rises, else the jump rises and the crouch sinks', () => {
  for (const mode of ['swimming', 'flying'] as const) {
    assert.deepEqual(read({ up: 0.5 }, mode), [0, 0.5, 0, false, false])
    assert.deepEqual(read({ jump: true }, mode), [0, 1, 0, true, false])
    assert.deepEqual(read({ crouch: true }, mode), [0, -1, 0, false, true])
    assert.deepEqual(read({ jump: true, up: -0.25 }, mode), [0, -0.25, 0, true, false])
    // Looking 30° up, a full stick ahead climbs as the keys do: cut to 1 with its rise.
    const [x, y, z] = read({ forward: 1 }, mode, Math.PI / 6)
    assert.ok(x === 0 && y > 0.4 && z < -0.8 && Math.abs(Math.hypot(y, z) - 1) < 1e-6)
  }
  assert.deepEqual(read({ up: 1 }, 'walking'), [0, 0, 0, false, false])
})

test('an input moves the body when it asks a wish, a jump or a crouch', () => {
  assert.equal(givenMoves(null), false)
  assert.equal(givenMoves({}), false)
  assert.equal(givenMoves({ forward: 0, jump: false, up: NaN }), false)
  for (const given of [{ right: 1 }, { forward: -1 }, { wishX: 0.1 }, { wishZ: 1 }, { up: 1 }])
    assert.equal(givenMoves(given), true)
  assert.equal(givenMoves({ jump: true }), true)
  assert.equal(givenMoves({ crouch: true }), true)
})
