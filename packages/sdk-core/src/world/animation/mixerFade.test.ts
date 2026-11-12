import test from 'node:test'
import assert from 'node:assert/strict'
// Fades and cross-fades of the mixer's actions, and Unreal's montage: blend in, blend out at the end.
import { animation } from './family.ts'
import { Mixer, playingOn, richUpdate, type Action } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

/** What `action` counts in the blend: its weight taken by its fade. */
const counts = (action: Action) => action.weight * action._fade

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A root with an `arm` node, two still clips holding its x at 10 and at 20, and a ramp moving it
 *  100 a second over two seconds. */
function rig() {
  const root = new Object3D(),
    arm = new Object3D()
  arm.name = 'arm'
  root.add(arm)
  const hold = (name: string, x: number, duration = 1) =>
    animation.clip(name, duration, [animation.numberTrack('arm.position.x', [0, duration], [x, x])])
  const ramp = animation.clip('ramp', 2, [
    animation.numberTrack('arm.position.x', [0, 2], [0, 200]),
  ])
  return {
    root,
    arm,
    mixer: new Mixer(root),
    ten: hold('ten', 10),
    twenty: hold('twenty', 20),
    ramp,
  }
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

test('a fade of seconds below 0 or NaN is one of no time, as Unreal keeps no blend time below 0', () => {
  const { arm, mixer, ten, twenty } = rig()
  let ended = 0
  const action = mixer.clipAction(ten).fadeIn(NaN)
  action.onFinished = () => ended++
  mixer.update(0.1)
  assert.deepEqual([action.playingNow, counts(action), ended], [true, 1, 0], 'in at once')
  close(arm.position.x, 10)
  action.fadeOut(-1)
  mixer.update(0)
  assert.deepEqual([action.playingNow, ended], [false, 1], 'out at once, told')
  const other = mixer.clipAction(twenty).fadeIn(-1)
  mixer.update(0)
  assert.deepEqual([other.playingNow, counts(other)], [true, 1], 'a stopped one in at once')
  other.fadeOut(NaN)
  mixer.update(0)
  assert.equal(other.playingNow, false, 'out at once')
  // A montage of no blend out is still one, which the next of its layer blends out.
  const first = mixer.playMontage(ten, { blendIn: 0, blendOut: NaN })
  mixer.update(0.1)
  const second = mixer.playMontage(twenty, { blendIn: 0, blendOut: -1 })
  mixer.update(0.1)
  mixer.playMontage(ten, { instance: 'third', blendIn: 0 })
  mixer.update(0.1)
  assert.deepEqual([first.playingNow, second.playingNow], [false, false], 'each out by the next')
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

test('a montage of no blend in counts whole at once: a seek poses it over the base, and only it plays on the root', () => {
  const { root, arm, mixer, ten, twenty } = rig()
  assert.equal(playingOn(root), null, 'nothing plays on the root')
  mixer.play(ten)
  mixer.update(0.1)
  const other = new Mixer(root)
  assert.equal(playingOn(root), mixer)
  assert.equal(playingOn(root, mixer), null, 'but it, none')
  const montage = mixer.playMontage(twenty, { blendIn: 0 }).seek(0)
  assert.equal(counts(montage), 1)
  close(arm.position.x, 20, 'posed by the seek, before any update')
  assert.equal(playingOn(arm), null, 'a mixer plays on its own root alone')
  assert.notEqual(playingOn(root), other, 'a mixer playing nothing is none')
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

test('a montage played again while it plays starts anew over its earlier instance blending out', () => {
  const { arm, mixer, ramp } = rig()
  const montage = mixer.playMontage(ramp)
  mixer.update(0.5)
  close(arm.position.x, 50, 'in full')
  assert.equal(mixer.playMontage(ramp), montage, 'the action plays the new instance')
  mixer.update(0.016)
  close(counts(montage), 0.064, 'blending in from its start')
  close(montage.time, 0.016)
  // Not the new instance's 6.4 % over the rest: the earlier one goes on under it, blending out.
  close(arm.position.x, 0.064 * 1.6 + 0.936 * 51.6, 'no pop')
  mixer.update(0.3)
  close(arm.position.x, 31.6, 'the earlier one blended out: the new instance alone')
  const write = richUpdate.write!,
    walked = new Set<number>()
  richUpdate.write = (on, actions, ...rest) => (
    walked.add(actions.length),
    write(on, actions, ...rest)
  )
  for (let again = 0; again < 5; again++) {
    mixer.playMontage(ramp)
    mixer.update(0.5)
  }
  richUpdate.write = write
  assert.deepEqual([...walked], [2], 'its earlier instance made once, taken again')
})

test('a montage blends out the montages of its layer over its blend in, not those of others', () => {
  const { arm, mixer, ten, twenty } = rig()
  const first = mixer.playMontage(ten, { blendIn: 0 }),
    above = mixer.playMontage(twenty, { layer: 2, blendIn: 0 })
  above.weight = 0
  mixer.update(0.1)
  mixer.playMontage(twenty, { instance: 'next', blendIn: 0.2 })
  mixer.update(0.1)
  close(arm.position.x, 15, 'half of each, not their mean over a weight of 1.5')
  mixer.update(0.1)
  close(arm.position.x, 20, 'the next alone')
  assert.equal(first.playingNow, false, 'the first blended out and stopped')
  assert.equal(above.playingNow, true, 'a montage of another layer plays on')
})

test('a montage played again blending in hands on what it counts; one blending out keeps its blend', () => {
  const { arm, mixer, ramp, ten, twenty } = rig()
  mixer.playMontage(ramp)
  mixer.update(0.125)
  close(arm.position.x, 0.5 * 12.5, 'half blended in')
  mixer.playMontage(ramp)
  mixer.update(0.0625)
  // The earlier instance down from the half it counted over the blend in, the new one up from 0.
  close(arm.position.x, 0.25 * 6.25 + 0.375 * 18.75, 'neither summed past what they counted')
  const ending = mixer.playMontage(ten, { layer: 3, blendIn: 0, blendOut: 0.4 })
  mixer.update(0.6)
  mixer.update(0.2)
  close(counts(ending), 0.5, 'half blended out')
  mixer.playMontage(twenty, { layer: 3, blendIn: 0.1 })
  mixer.update(0.15)
  close(counts(ending), 0.125, "its blend out goes on as it was, not over the next one's blend in")
})

test("a 'once' action its clock takes past its end forgets its fade and its blend out", () => {
  const { arm, mixer, ten } = rig()
  const montage = mixer.playMontage(ten, { blendIn: 5 })
  mixer.update(2)
  assert.equal(montage.playingNow, false, 'ended by its clock, its blend in under way')
  assert.deepEqual([montage._fade, montage._fadeRate, montage._blendOut], [1, 0, -1])
  montage.time = 0
  montage.play()
  mixer.update(0.9)
  close(arm.position.x, 10, 'played again: in full')
  mixer.update(0.05)
  close(arm.position.x, 10, 'and no blend out left from the montage')
})

test('a fade over infinite seconds never moves: its action counts what it counted, a stopped one nothing, as Unreal blends over no end', () => {
  const { arm, mixer, ten } = rig()
  const action = mixer.clipAction(ten).fadeIn(Infinity)
  mixer.update(0.1)
  mixer.update(0.1)
  assert.deepEqual([action.playingNow, counts(action)], [true, 0])
  close(arm.position.x, 0, 'nothing of it written')
})
