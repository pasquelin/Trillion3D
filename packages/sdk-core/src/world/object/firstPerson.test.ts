import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'

// The two first-person switches of an object (`Object3D.firstPerson`,
// `Object3D.firstPersonWorldSpaceRepresentation`): off by default, never both, copied with the node.
test('both switches are off by default and a node is one or the other', () => {
  const arms = object.mesh(geometry.box(1, 1, 1))
  assert.deepEqual([arms.firstPerson, arms.firstPersonWorldSpaceRepresentation], [false, false])
  arms.firstPerson = true
  assert.throws(() => (arms.firstPersonWorldSpaceRepresentation = true), RangeError)
  arms.firstPerson = false
  arms.firstPersonWorldSpaceRepresentation = true
  assert.throws(() => (arms.firstPerson = true), RangeError)
})

test('a copy takes the switches, the one turned off first', () => {
  const body = object.mesh(geometry.box(1, 1, 1))
  body.firstPersonWorldSpaceRepresentation = true
  const other = object.mesh(geometry.box(1, 1, 1))
  other.firstPerson = true
  other.copy(body)
  assert.deepEqual([other.firstPerson, other.firstPersonWorldSpaceRepresentation], [false, true])
})

// The switches beside them, each a boolean copied with the node: the contact shadow rays let through an
// object (`Object3D.castContactShadow`), the object taken out of the distance fields' scene
// (`Object3D.affectDistanceFieldLighting`), and held out of the image's alpha (`Object3D.holdout`).
for (const [name, on] of [
  ['castContactShadow', true],
  ['affectDistanceFieldLighting', true],
  ['holdout', false],
] as const)
  test(`the ${name} switch is ${on ? 'on' : 'off'} by default, a boolean, and copied with the node`, () => {
    const wall = object.mesh(geometry.box(1, 1, 1))
    assert.equal(wall[name], on)
    assert.throws(() => (wall[name] = Number(!on) as never), TypeError)
    assert.equal(wall[name], on, 'a refused write changes nothing')
    wall[name] = !on
    const other = object.mesh(geometry.box(1, 1, 1))
    other.copy(wall)
    assert.equal(other[name], !on)
    other.copy(object.mesh(geometry.box(1, 1, 1)))
    assert.equal(other[name], on, 'a copy of a default node is the default again')
  })
