import assert from 'node:assert/strict'
import test from 'node:test'
import { Blend, Blends } from './blend.ts'
import { WEIGHED, handed } from './handOver.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'

/** `blends.add` of `value` to `blend`, counted `weight`, handed as the mixer hands it
 *  (`handOver.ts`). */
function add(blends: Blends, blend: Blend, value: number[], weight: number) {
  handed[WEIGHED] = weight
  blends.add(blend, value)
}

/** `blends.addDifference` of `difference` to `blend`, counted `weight` (`add`). */
function addDifference(blends: Blends, blend: Blend, difference: number[], weight: number) {
  handed[WEIGHED] = weight
  blends.addDifference(blend, difference)
}

test('one property shares a blend across targets while arrays preserve untracked values and their identity', () => {
  const owner = { weights: [4, 8, 12, 99], other: 10 }
  const held = owner.weights
  const blends = new Blends()
  const target = { owner, field: 'weights', value: [0, 0, 0] }
  const blend = blends.of(target, false)
  assert.equal(blends.of(target, false), blend)
  assert.equal(blends.of({ ...target }, false), blend)
  assert.notEqual(blends.of({ owner, field: 'other', value: [0] }, false), blend)
  assert.notEqual(blends.of({ ...target, owner: { weights: [1, 2, 3] } }, false), blend)
  add(blends, blend, [8, 12, 16], 0.5)
  blends.write()
  assert.equal(owner.weights, held)
  assert.deepEqual(held, [6, 10, 14, 99])
  add(blends, blend, [6, 9, 12], 2)
  add(blends, blend, [0, 3, 6], 1)
  blends.write()
  assert.deepEqual(held, [4, 7, 10, 99])
  held[0] = 100
  blends.write()
  assert.equal(held[0], 100, 'idle frames do not rewrite properties')
  target.field = 'other'
  add(blends, blends.of(target, false), [1, 2, 3], 1)
  blends.write()
  assert.deepEqual(owner.weights, [1, 2, 3, 99], 'a target remains bound on first use')
  assert.equal(owner.other, 10)
})

test('colour rest channels and additive numbers reset for each touched frame', () => {
  const colour = {
    r: 0.2,
    g: 0.4,
    b: 0.6,
    setRGB(r: number, g: number, b: number) {
      Object.assign(this, { r, g, b })
    },
  }
  const owner = { colour, opacity: 8 }
  const blends = new Blends()
  const rgb = blends.of({ owner, field: 'colour', value: [0, 0, 0] }, false)
  const opacity = blends.of({ owner, field: 'opacity', value: [0] }, false)
  add(blends, rgb, [1, 0.8, 0.2], 0.5)
  addDifference(blends, opacity, [4], 0.5)
  addDifference(blends, opacity, [100], -2)
  blends.write()
  near([colour.r, colour.g, colour.b], [0.6, 0.6, 0.4], 'blend', 1e-12)
  assert.equal(owner.opacity, 10)
  addDifference(blends, opacity, [2], 1)
  blends.write()
  assert.equal(owner.opacity, 10, 'the previous additive frame must not accumulate')
  add(blends, opacity, [100], -1)
  blends.write()
  assert.equal(owner.opacity, 8)
})

test('additive rotations compose partial turns, respect hemispheres and reset their identity', () => {
  const owner = { rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }
  const blends = new Blends()
  const blend = blends.of({ owner, field: 'rotation', value: [0, 0, 0, 1] }, true)
  addDifference(blends, blend, [0, 0, 1, 0], 0.5)
  blends.write()
  near(owner.rotation, [0.5, 0.5, 0.5, 0.5], 'blend', 1e-12)
  add(blends, blend, [0, 0, 0, 1], 1)
  addDifference(blends, blend, [0, 0, -Math.SQRT1_2, -Math.SQRT1_2], 0.5)
  blends.write()
  near(owner.rotation, [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)], 'blend', 1e-12)
  add(blends, blend, [0, 0, 0, 1], 1)
  addDifference(blends, blend, [Math.SQRT1_2, 0, 0, Math.SQRT1_2], 1)
  addDifference(blends, blend, [0, 0, Math.SQRT1_2, Math.SQRT1_2], 1)
  blends.write()
  near(owner.rotation, [0.5, -0.5, 0.5, 0.5], 'blend', 1e-12)
  add(blends, blend, [0, 0, 0, 1], 1)
  blends.write()
  near(owner.rotation, [0, 0, 0, 1], 'blend', 1e-12)
})

test('plain vector values without setters remain readable without throwing on write', () => {
  const owner = { vector: { x: 1, y: 2, z: 3 } }
  const blends = new Blends()
  const blend = blends.of({ owner, field: 'vector', value: [0, 0, 0] }, false)
  add(blends, blend, [9, 9, 9], 1)
  assert.doesNotThrow(() => blends.write())
  assert.deepEqual(owner.vector, { x: 1, y: 2, z: 3 })
})

test('many additive quarter turns retain their rotation without losing numeric scale', () => {
  const owner = { rotation: [0, 0, 0, 1] }
  const blends = new Blends()
  const blend = blends.of({ owner, field: 'rotation', value: [0, 0, 0, 1] }, true)
  // 1101 quarter turns are 275 whole turns followed by one quarter turn.
  for (let i = 0; i < 1101; i++) addDifference(blends, blend, [0, 0, 1, 0], 0.5)
  blends.write()
  assert.ok(Math.abs(Math.abs(owner.rotation[2]) - Math.SQRT1_2) < 1e-12)
  assert.ok(Math.abs(owner.rotation[2] * owner.rotation[3] - 0.5) < 1e-12)
  near(owner.rotation.slice(0, 2), [0, 0], 'blend', 1e-12)
})

test('a newly bound rotation can publish its rest pose before any action touches it', () => {
  const owner = { rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }
  new Blend(owner, 'rotation', true, 4).write()
  near(owner.rotation, [0, Math.SQRT1_2, 0, Math.SQRT1_2], 'blend', 1e-12)
})

test('morph arrays wider than a quaternion blend signed values and preserve every additive channel', () => {
  const owner = { weights: [1, 2, 3, 4, 5] }
  const blends = new Blends()
  const blend = blends.of({ owner, field: 'weights', value: [0, 0, 0, 0, 0] }, false)
  add(blends, blend, [1, 2, 3, 4, 5], 1)
  add(blends, blend, [-1, -2, -3, -4, -5], 1)
  blends.write()
  assert.deepEqual(owner.weights, [0, 0, 0, 0, 0])
  addDifference(blends, blend, [0, 0, 0, 0, 0], 1)
  blends.write()
  assert.deepEqual(owner.weights, [1, 2, 3, 4, 5])
})
