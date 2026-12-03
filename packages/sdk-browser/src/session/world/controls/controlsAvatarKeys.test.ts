// The keys an avatar hears are read as they change — never at every step —, and again at the first step
// the game's input no longer stands in their place: a vehicle's pedals, a page's move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Avatar, AvatarInput } from '../../../modules/avatar/index.ts'
import { handWorld } from './controlsHand.fixture.ts'

test('a vehicle avatar’s pedals: the keys as they change, the game’s input, the keys again once it is gone', () => {
  const { controls, frame, surface } = handWorld()
  const throttle: number[] = []
  controls.possess({
    body: new Object3D(),
    vehicle: { drive: (input) => void throttle.push(input.throttle) },
  })
  frame()
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  frame()
  assert.deepEqual(throttle, [1], 'W pressed')
  controls.input = { forward: 0 }
  frame()
  controls.input = null
  frame()
  frame()
  assert.deepEqual(throttle, [1, 0, 1], 'the game’s input, then W still held')
  controls.dispose()
})

test('a driven avatar’s move: the keys as they change, heard at each step', () => {
  const { controls, frame, surface } = handWorld()
  const forward: number[] = []
  controls.possess({
    body: new Object3D(),
    drive: (input: Readonly<AvatarInput>) => void forward.push(input.forward),
  })
  frame()
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  frame()
  surface.key('keyup', { code: 'KeyW', key: 'w' })
  frame()
  assert.deepEqual(forward, [0, 1, 0])
  controls.dispose()
})

test('an avatar reads no key at a step no key changed: a vehicle’s pedals, a page’s move', (t) => {
  const avatars: Avatar[] = [
    { body: new Object3D(), vehicle: { drive() {} } },
    { body: new Object3D(), drive() {} },
  ]
  for (const avatar of avatars) {
    const { controls, frame, surface } = handWorld()
    controls.possess(avatar)
    surface.key('keydown', { code: 'KeyW', key: 'w' })
    frame()
    frame()
    // A key's code looked up in a set of held keys is a key read.
    const has = Set.prototype.has,
      read = { keys: 0 }
    const spy = t.mock.method(Set.prototype, 'has', function (this: Set<unknown>, value: unknown) {
      if (typeof value === 'string' && /^(Key|Arrow|Space)/.test(value)) read.keys++
      return has.call(this, value)
    })
    for (let i = 0; i < 5; i++) frame()
    spy.mock.restore()
    assert.equal(read.keys, 0, avatar.vehicle ? 'a vehicle' : 'a driven avatar')
    controls.dispose()
  }
})
