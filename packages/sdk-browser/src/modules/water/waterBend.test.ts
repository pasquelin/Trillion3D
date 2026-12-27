// What the water's shading tells the bed's motion of a texel (`waterFlag`, `waterBendOf`): that it is water, as the composite and the
// clouds read it, and the index the bed is seen through where the bed is most of what it shows (`waterVolume`); and there, read at one texel, how far off
// it lies (`waterNearest`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WATER_BEND_WGSL } from './waterBendWgsl.ts'
import { seen } from './waterRefraction.fixture.ts'

type Flags = { waterFlag: (ior: number) => number; waterBendOf: (flag: number) => number }
const { waterFlag, waterBendOf } = shaderRun<Flags>(
  wgslModule(WATER_BEND_WGSL),
  ['waterFlag', 'waterBendOf'],
  {},
)
/** The byte the flag is written as (`waterSpecularBytes`). */
const byteOf = (ior: number) => Math.round(waterFlag(ior) * 255)

test('the flag tells water by a byte that is not zero, and by its lower half the index to a 250th', () => {
  assert.equal(byteOf(0), 255, 'as the water that tells nothing of its bed')
  for (const none of [0, 128, 200, 255]) assert.equal(waterBendOf(none), 0, `${none}`)
  for (const ior of [1, 1.1, 1.33, 1.5, 2]) {
    const byte = byteOf(ior)
    assert.ok(byte > 0 && byte < 128, `${ior}: ${byte}`)
    assert.ok(Math.abs(waterBendOf(byte) - ior) <= 0.0041, `${ior}: ${waterBendOf(byte)}`)
  }
})

test('the bed is told where more than half of its light reaches the eye', () => {
  const shot = { depth: 0.5, pitch: 45, ior: 1.33 }
  assert.ok(Math.abs(seen(shot).bend - 1.33) < 1e-6, 'clear water')
  assert.equal(
    seen({ ...shot, fresnel: 0.4 }).bend > 1,
    true,
    'the surface reflects less than half',
  )
  assert.equal(seen({ ...shot, fresnel: 0.6 }).bend, 0, 'the surface reflects more')
})

/** How much the normal turns a metre for the bent places, half a metre down, to part by a texel more. */
const TURN = 1 / (0.5 * (1 - 1 / 1.33))

test('the bed is read at one texel, and its place told, where the temporal pass takes it and the bed is most of the light', () => {
  const shot = { depth: 0.5, pitch: 45, ior: 1.33, nearest: 0 }
  const { place, light } = seen(shot)
  const between = seen({ ...shot, nearest: undefined })
  assert.ok(
    place.some((v) => v !== 0),
    'one texel',
  )
  place.forEach((v, axis) => {
    const read = between.read[axis]! * [640, 360][axis]!
    const off = Math.floor(read) + 0.5 - read
    assert.ok(Math.abs(v - off) < 0.003 && Math.abs(v) <= 0.5, `axis ${axis}: ${v}, ${off} off`)
  })
  assert.ok(Math.abs(light - between.light) < 1e-6, 'an even bed is as bright')
  for (const [name, got] of Object.entries({
    'where it takes no place': between,
    'where the surface reflects more': seen({ ...shot, fresnel: 0.6 }),
    'where the shading tells nothing of the bed': seen({ ...shot, steady: false }),
    'where ripples bend neighbours apart': seen({ ...shot, nearest: 0.11 * TURN }),
  })) {
    assert.deepEqual(got.place, [0, 0], name)
  }
  const half = seen({ ...shot, nearest: 0.075 * TURN })
  half.place.forEach((v, axis) =>
    assert.ok(Math.abs(v - place[axis]! / 2) < 1e-3, 'half of each read, half as far off'),
  )
  assert.ok(Math.abs(half.light - light) < 1e-6)
})
