import test from 'node:test'
import assert from 'node:assert/strict'
import { ObjectPhysics } from './objectPhysics.ts'
import { MAX_ANGULAR_VELOCITY } from './layout.ts'

test('a body keeps what it is made with beyond its shape, every one left out at its default', () => {
  const plain = new ObjectPhysics('dynamic')
  assert.equal(plain.maxAngularVelocity, MAX_ANGULAR_VELOCITY)
  assert.deepEqual(plain.centerOfMassOffset, [0, 0, 0])
  assert.deepEqual(plain.inertiaScale, [1, 1, 1])
  assert.equal(plain.startAwake, true)
  const offset: [number, number, number] = [0, -0.4, 0.1]
  const made = new ObjectPhysics({
    ...{ maxAngularVelocity: 3, centerOfMassOffset: offset, inertiaScale: [2, 1, 0.5] },
    startAwake: false,
  })
  offset[1] = 7 // the page's own array, written after: the body keeps its copy
  assert.deepEqual(
    [made.maxAngularVelocity, made.centerOfMassOffset, made.inertiaScale, made.startAwake],
    [3, [0, -0.4, 0.1], [2, 1, 0.5], false],
  )
  assert.ok(Object.isFrozen(made.centerOfMassOffset) && Object.isFrozen(made.inertiaScale))
})

test('a spin not above 0, an offset not three finite numbers, a scale not three above 0 are refused', () => {
  const make = (options: object) => () => new ObjectPhysics({ type: 'dynamic', ...options })
  for (const maxAngularVelocity of [0, -1, NaN, Infinity])
    assert.throws(make({ maxAngularVelocity }), /maxAngularVelocity is above 0/)
  for (const centerOfMassOffset of [
    [0, 0],
    [0, NaN, 0],
    [0, 0, Infinity],
  ])
    assert.throws(make({ centerOfMassOffset }), /centerOfMassOffset is three finite numbers/)
  for (const inertiaScale of [
    [1, 1],
    [1, 0, 1],
    [1, 1, -2],
    [1, NaN, 1],
  ])
    assert.throws(make({ inertiaScale }), /inertiaScale is three numbers above 0/)
  assert.doesNotThrow(make({ centerOfMassOffset: [-1, 0, 2], inertiaScale: [0.1, 1, 10] }))
})
