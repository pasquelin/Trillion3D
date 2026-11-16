// What a avatar's callback reads is what Unreal's `GetAvatar()` reads at that point: inside
// `onUnpossessed` the avatar let go is still the one in hand (`UnPossessed`), inside `onPossessed` the
// one taken is (`ReceivePossess`), an arm written there that avatar's. A change asked from a callback
// applies once the change under way and its callbacks are through, so no later callback reads a hand
// that is not yet, or no longer, its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { handWorld, told } from './controlsHand.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'
import { armOf } from './possession.ts'
import type { Avatar } from '../../../modules/avatar/engine.ts'

test('inside `onUnpossessed` the avatar let go is still in hand; inside `onPossessed` the one taken is', () => {
  const { controls, frame } = handWorld()
  const read: unknown[] = []
  const avatar = (name: string): Avatar => ({
    body: new Object3D(),
    onPossessed: () => void read.push(`${name}+`, controls.avatar, controls.kind),
    onUnpossessed: () => void read.push(`${name}-`, controls.avatar, controls.kind),
  })
  const a = avatar('A'),
    b = avatar('B')
  controls.possess(a)
  frame()
  controls.possess(b)
  controls.possess('character')
  assert.deepEqual(read, [
    ...['A+', a, 'avatar'],
    ...['A-', a, 'avatar'],
    ...['B+', b, 'avatar'],
    ...['B-', b, 'avatar'],
  ])
  controls.dispose()
})

test('a respawn asked in `onUnpossessed` while the page takes another: each told with its own hand, none stale', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = []
  const c = told(heard, 'C')
  let inB: unknown = null
  const b: Avatar = {
    body: new Object3D(),
    onPossessed() {
      inB = controls.avatar
      controls.armLength = 9
    },
    onUnpossessed: () => void heard.push('B-'),
  }
  controls.possess(told(heard, 'A', () => controls.possess(c)))
  frame()
  controls.possess(b)
  // B is taken, told so with B in hand — its arm written its own —, then let go for the respawn.
  assert.equal(inB, b)
  assert.deepEqual(heard, ['A+', 'A-', 'B-', 'C+'])
  assert.deepEqual([controls.avatar, armOf(b).armLength, armOf(c).armLength], [c, 9, 3])
  controls.dispose()
})

test('a change asked from a callback is checked at its call against the hand it will apply to', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = [],
    thrown: string[] = []
  const ask = (change: () => void) => {
    try {
      change()
    } catch (error) {
      thrown.push((error as { code: string }).code)
    }
  }
  // Inside A's `onUnpossessed` while an `unpossess` is under way: A is still in hand, yet the hand
  // the change leaves holds none, so the avatar controls are refused there and then.
  controls.possess(told(heard, 'A', () => ask(() => (controls.kind = 'avatar'))))
  frame()
  controls.unpossess()
  assert.deepEqual([thrown, controls.kind, controls.avatar], [['NO_AVATAR'], 'orbit', null])
  controls.dispose()
})

test('taking the one in hand again changes nothing: no callback, no controls made again, no frame', () => {
  const { controls, frame, made } = handWorld('character')
  frame()
  const heard: string[] = []
  const a = told(heard, 'A')
  for (const target of ['character', a, a] as const) {
    controls.possess(target)
    const frames = made.frames
    controls.possess(target)
    assert.equal(made.frames, frames, String(target))
  }
  assert.deepEqual([heard, made.bodies], [['A+'], 1])
  controls.dispose()
})

test('a change asked from a callback, refused by the time it applies, is reported and changes nothing', () => {
  const { controls, frame, reported } = handWorld()
  controls.vehicle = { drive() {} }
  // Inside A's `onUnpossessed` the vehicle controls are asked — a vehicle there —, then the vehicle
  // taken away: when the change applies, it has none.
  const a = told([], 'A', () => {
    controls.kind = 'vehicle'
    controls.vehicle = null
  })
  controls.possess(a)
  frame()
  controls.unpossess()
  const codes = reported.map((error) => (error as { code: string }).code)
  assert.deepEqual([controls.kind, codes], ['orbit', ['NO_VEHICLE']])
  controls.dispose()
})

test('a change that fails midway leaves none waiting: the next applies alone', () => {
  let refuse = false
  const controls = worldControlsHandle(
    'orbit',
    () => new Camera('perspective'),
    fixtureSurface(400).element,
    () => {
      if (refuse) throw new Error('the frame asked is refused')
    },
  )
  const heard: string[] = []
  const c = told(heard, 'C'),
    d = told(heard, 'D')
  // A's `onUnpossessed` asks C, which waits for the change under way: that change fails.
  controls.possess(told(heard, 'A', () => controls.possess(c)))
  refuse = true
  assert.throws(() => controls.possess(told(heard, 'B')), /refused/)
  refuse = false
  controls.possess(d)
  assert.equal(controls.avatar, d)
  assert.ok(!heard.includes('C+'), 'the change waiting when it failed is dropped')
  controls.dispose()
})

test('the vehicle taken away in `onUnpossessed` while `unpossess` gives it back: reported, the controls none', () => {
  const { controls, frame, reported } = handWorld()
  controls.vehicle = { drive() {} }
  controls.kind = 'vehicle'
  // Allowed: the avatar is still in hand, the vehicle controls not in place.
  controls.possess(told([], 'A', () => (controls.vehicle = null)))
  frame()
  controls.unpossess()
  const codes = reported.map((error) => (error as { code: string }).code)
  assert.deepEqual([controls.kind, controls.avatar, codes], ['none', null, ['NO_VEHICLE']])
  // Nothing drives without a vehicle: none can be refused it.
  controls.vehicle = null
  controls.dispose()
})
