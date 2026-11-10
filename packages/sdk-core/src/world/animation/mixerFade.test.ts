import test from 'node:test'
import assert from 'node:assert/strict'
// Fades and cross-fades of the mixer's actions, and Unreal's montage: blend in, blend out at the end.
import { animation } from './family.ts'
import { Mixer, type Action } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

/** What `action` counts in the blend: its weight taken by its fade. */
const counts = (action: Action) => action.weight * action._fade

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A root with an `arm` node and two still clips holding its x at 10 and at 20. */
function rig() {
  const root = new Object3D(),
    arm = new Object3D()
  arm.name = 'arm'
  root.add(arm)
  const hold = (name: string, x: number, duration = 1) =>
    animation.clip(name, duration, [animation.numberTrack('arm.position.x', [0, duration], [x, x])])
  return { root, arm, mixer: new Mixer(root), ten: hold('ten', 10), twenty: hold('twenty', 20) }
}

test('a fade in counts its action from nothing to all of it, linearly, over its seconds', () => {
  const { arm, mixer, ten } = rig()
  const action = mixer.clipAction(ten).fadeIn(1)
  assert.equal(action.playingNow, true)
  assert.equal(counts(action), 0)
  mixer.update(0.25)
  close(counts(action), 0.25, 'weight')
  // Over the rest x of 0: a quarter of 10.
  close(arm.position.x, 2.5, 'x')
  mixer.update(0.5)
  close(arm.position.x, 7.5, 'x')
  mixer.update(0.5)
  assert.equal(counts(action), 1)
  close(arm.position.x, 10, 'x')
})

test('a fade out ends by stopping its action, told once by onFinished', () => {
  const { mixer, ten } = rig()
  const action = mixer.play(ten)
  let finished = 0
  action.onFinished = (done) => {
    assert.equal(done, action)
    finished++
  }
  action.fadeOut(0.5)
  mixer.update(0.25)
  close(counts(action), 0.5)
  assert.equal(action.playingNow, true)
  mixer.update(0.25)
  assert.equal(action.playingNow, false)
  assert.equal(finished, 1)
  assert.equal(counts(action), 1, 'a stopped action forgets its fade')
  mixer.update(1)
  assert.equal(finished, 1)
  // A stopped action fades out of nothing: it stays stopped and tells nothing.
  action.fadeOut(1)
  assert.equal(action.playingNow, false)
  assert.equal(finished, 1)
})

test('a cross-fade hands one action over to another, their weights summing to one', () => {
  const { arm, mixer, ten, twenty } = rig()
  const from = mixer.play(ten),
    to = mixer.clipAction(twenty)
  mixer.update(0.1)
  assert.equal(from.crossFadeTo(to, 1), from)
  for (const t of [0.25, 0.5, 0.75]) {
    mixer.update(0.25)
    close(counts(from) + counts(to), 1)
    close(arm.position.x, 10 + 10 * t, `x at ${t}`)
  }
  mixer.update(0.25)
  assert.equal(from.playingNow, false)
  close(arm.position.x, 20)
})

test('a fade of no seconds is done by the next update, as a montage stopped with no blend', () => {
  const { arm, mixer, ten } = rig()
  let ended = 0
  const action = mixer.clipAction(ten).fadeIn(0)
  action.onFinished = () => ended++
  mixer.update(0.1)
  assert.equal(counts(action), 1)
  close(arm.position.x, 10, 'in full at once')
  action.fadeOut(0)
  assert.equal(action.playingNow, true, 'until the next update')
  mixer.update(0)
  assert.equal(action.playingNow, false)
  assert.equal(ended, 1)
  action.play().fadeIn(0)
  mixer.update(0)
  assert.equal(counts(action), 1, 'a fade to where it stands is done too')
  assert.equal(action.playingNow, true, 'and stands there, playing')
})

test('a montage in the base layer, in at once, still blends out over its last seconds', () => {
  const { mixer, twenty } = rig()
  const montage = mixer.playMontage(twenty, { layer: 0, blendIn: 0, blendOut: 0.4 })
  mixer.update(0.1)
  close(counts(montage), 1, 'in at once')
  mixer.update(0.5)
  mixer.update(0.2)
  close(counts(montage), 0.5, 'half blended out')
})

test('a montage fading out already is not blended out again over its last seconds', () => {
  const { mixer, twenty } = rig()
  const montage = mixer.playMontage(twenty, { blendIn: 0, blendOut: 0.4 })
  mixer.update(0.5)
  montage.fadeOut(1)
  mixer.update(0.1)
  mixer.update(0.2)
  close(counts(montage), 0.7, 'its own fade out, not the blend out')
})

test('a montage fades in over the base, fades out over its last seconds, then stops', () => {
  const { arm, mixer, ten, twenty } = rig()
  mixer.play(ten)
  let ended = 0
  const montage = mixer.playMontage(twenty, { blendIn: 0.2, blendOut: 0.4 })
  montage.onFinished = () => ended++
  assert.equal(montage.layer, 1)
  assert.equal(montage.loop, 'once')
  mixer.update(0.1)
  // Half blended in: the base 10 replaced by half of 20.
  close(arm.position.x, 15, 'blending in')
  mixer.update(0.2)
  close(arm.position.x, 20, 'in full')
  mixer.update(0.3)
  close(counts(montage), 1, 'until its blend out')
  // 0.6 played, 0.4 left: the blend out starts and lasts what is left.
  mixer.update(0.2)
  close(counts(montage), 0.5, 'half blended out')
  close(arm.position.x, 15)
  mixer.update(0.2)
  assert.equal(montage.playingNow, false)
  assert.equal(ended, 1, 'told once, though its fade and its end meet')
  mixer.update(0.1)
  close(arm.position.x, 10, 'the base again')
})
