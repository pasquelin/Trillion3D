// The keys a pawn hears are read as they change — never at every step —, and again at the first step
// the game's input no longer stands in their place: a vehicle's pedals, a page's move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PawnInput } from '../../../modules/pawn/pawn.ts'
import { handWorld } from './controlsHand.fixture.ts'
import type { Pawn } from '../../../modules/pawn/pawn.ts'

test('a vehicle pawn’s pedals: the keys as they change, the game’s input, the keys again once it is gone', () => {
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

test('a driven pawn’s move: the keys as they change, heard at each step', () => {
  const { controls, frame, surface } = handWorld()
  const forward: number[] = []
  controls.possess({
    body: new Object3D(),
    drive: (input: Readonly<PawnInput>) => void forward.push(input.forward),
  })
  frame()
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  frame()
  surface.key('keyup', { code: 'KeyW', key: 'w' })
  frame()
  assert.deepEqual(forward, [0, 1, 0])
  controls.dispose()
})

test('a pawn reads no key at a step no key changed: a vehicle’s pedals, a page’s move', (t) => {
  const pawns: Pawn[] = [
    { body: new Object3D(), vehicle: { drive() {} } },
    { body: new Object3D(), drive() {} },
  ]
  for (const pawn of pawns) {
    const { controls, frame, surface } = handWorld()
    controls.possess(pawn)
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
    assert.equal(read.keys, 0, pawn.vehicle ? 'a vehicle' : 'a driven pawn')
    controls.dispose()
  }
})
