// The animation is a module, on by default: a world that says nothing of it advances its mixers and
// its sequences as it always did, and a call that asks the mixers' rich update fetches the graph's
// family at once. Switched off, its step advances neither — each holds its pose, and goes on from
// there once it is back on —, its frames wait for none of its code, and a call that asks the rich
// update while every world stands still owes the fetch to the first world that starts. Its part
// `cinematics` alone stops the sequences. The deformation's animation banks are no part of it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ANIMATION_MODULE } from '../../../../sdk-core/src/modules/animation/descriptor.ts'
import { createBankClock } from '../../../../sdk-core/src/world/animation/bankClock.ts'
import { advanceMixers, richUpdate } from '../../../../sdk-core/src/world/animation/mixer.ts'
import type { Mixer } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createSequence } from '../../../../sdk-core/src/world/sequence/sequenceTracks.ts'
import type {
  Sequence,
  SequenceSpec,
} from '../../../../sdk-core/src/world/sequence/sequenceTypes.ts'
import { animation } from '../../api/animationFamily.ts'
import { families } from '../../session/host/families.ts'
import { frameFamilies } from '../../session/frameFamilies.ts'
import { createWorldFrames } from '../../session/world/frames/frames.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createWorldAnimation } from './worldAnimation.ts'

/** A clip sliding `arm` along x by 10 a second for 4 s. */
const slide = animation.clip('slide', 4, [
  animation.numberTrack('arm.position.x', [0, 4], [0, 40]),
])

/** A sequence's spec lifting `arm` along y by 10 a second for 4 s. */
const lift = (arm: Object3D): SequenceSpec => ({
  end: 4,
  tracks: [
    {
      kind: 'number',
      target: arm,
      property: 'position.y',
      channel: {
        keys: [
          { time: 0, value: 0, interpolation: 'linear' },
          { time: 4, value: 40, interpolation: 'linear' },
        ],
      },
    },
  ],
})

/** A world's animation under its modules, on a scene holding `arm`, its frames on a fixed step
 *  of 0.1 s: what it asked — the graph's family (`families.animationGraph.get`, never loaded), a
 *  frame —, its step, and whether its frame waits for the rich update. What a test plays on the
 *  scene is stopped after it, so no other test sees it playing. */
function worldOf(t: TestContext) {
  t.mock.method(performance, 'now', () => 1000)
  const fetches = t.mock.method(families.animationGraph, 'get', () => undefined)
  richUpdate.asked = false
  const told = { frames: 0 }
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    animation: createWorldAnimation(() => void told.frames++),
  })
  const frames = createWorldFrames(undefined, 0.1)
  const scene = new Object3D(),
    arm = new Object3D()
  arm.name = 'arm'
  scene.add(arm)
  const mixers: Mixer[] = [],
    sequences: Sequence[] = []
  t.after(() => {
    modules.dispose()
    for (const mixer of mixers) mixer.stopAll()
    advanceMixers(scene, 0) // each stopped mixer leaves the playing ones
    for (const sequence of sequences) sequence.pause()
    richUpdate.asked = false
  })
  return {
    modules,
    arm,
    told,
    step: () => frames.step(null, scene, null, modules.animation),
    fetched: () => fetches.mock.callCount(),
    waits: () => frameFamilies({ animation: modules.animation }).includes('animationGraph'),
    /** A mixer on the scene playing `slide`. */
    playing() {
      const mixer = animation.createMixer(scene)
      mixer.clipAction(slide).play()
      mixers.push(mixer)
      return mixer
    },
    /** A sequence under the scene lifting `arm`, playing. */
    sequence() {
      const sequence = createSequence(scene, lift(arm))
      sequence.play()
      sequences.push(sequence)
      return sequence
    },
  }
}

/** A call that asks the mixers' rich update — a fade out —, on a mixer of a node no world holds. */
const layered = () => animation.createMixer(new Object3D()).play(slide).fadeOut(0.5)

/** Whether `value` is `expected` to a billionth. */
const near = (value: number, expected: number) => Math.abs(value - expected) < 1e-9

test('the animation module is on by default, its part the cinematics', () => {
  assert.deepEqual(
    [ANIMATION_MODULE.name, ANIMATION_MODULE.enabledByDefault, ANIMATION_MODULE.parts],
    ['animation', true, ['cinematics']],
  )
  assert.deepEqual(ANIMATION_MODULE.requires, [])
})

// First of those that play: no mixer of another test plays yet.
test('a world that plays nothing: its stop and start ask nothing, fetch nothing', (t) => {
  const world = worldOf(t)
  world.modules.page.set('animation', false)
  world.modules.page.set('animation', true)
  world.modules.page.set('animation', { cinematics: false })
  world.modules.page.set('animation', { cinematics: true })
  assert.deepEqual([world.told.frames, world.fetched()], [0, 0])
})

test('no word: the step advances the mixers and the sequences, a layered call fetches at once', (t) => {
  const world = worldOf(t)
  assert.deepEqual(world.modules.page.state('animation'), {
    enabled: true,
    by: 'default',
    parts: { cinematics: {} },
  })
  world.playing()
  const sequence = world.sequence()
  for (let f = 0; f < 3; f++) world.step()
  assert.ok(near(world.arm.position.x, 2), `its clip advanced (${world.arm.position.x})`)
  assert.ok(near(sequence.time, 0.2), `its sequence moved (${sequence.time})`)
  layered()
  assert.deepEqual([world.fetched(), world.waits()], [1, true], 'fetched at the call, waited for')
  assert.equal(world.told.frames, 0, 'no frame of its own')
})

test('off: the step advances nothing, a layered call fetches nothing and holds no frame', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.step()
  world.modules.page.set('animation', false)
  for (let f = 0; f < 3; f++) assert.equal(world.step(), false, 'nothing asks the next frame')
  assert.ok(near(world.arm.position.x, 1), `its clip held (${world.arm.position.x})`)
  assert.ok(near(sequence.time, 0.1), `its sequence held (${sequence.time})`)
  layered()
  assert.equal(richUpdate.asked, true, 'asked, as a mixer asks it')
  assert.deepEqual([world.fetched(), world.waits()], [0, false], 'neither fetched nor waited for')
})

test('back on, what was asked is fetched, a frame asked, and each goes on from where it stood', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.step()
  world.modules.page.set('animation', false)
  layered()
  for (let f = 0; f < 5; f++) world.step()
  world.modules.page.set('animation', true)
  assert.deepEqual([world.fetched(), world.waits()], [1, true], 'the owed fetch asked now')
  assert.equal(world.told.frames, 1, 'what stood still plays: one frame asked')
  world.step()
  assert.ok(near(world.arm.position.x, 2), `its clip one step on, no jump (${world.arm.position.x})`)
  assert.ok(near(sequence.time, 0.2), `its sequence one step on, no jump (${sequence.time})`)
})

test('the part cinematics off stops the sequences alone; back on, they go on', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.modules.page.set('animation', { cinematics: false })
  world.step()
  world.step()
  assert.ok(near(world.arm.position.x, 2), `its clip advanced (${world.arm.position.x})`)
  assert.equal(sequence.time, 0, 'its sequence held')
  world.modules.page.set('animation', { cinematics: true })
  assert.equal(world.told.frames, 1, 'the sequence still plays: one frame asked')
  world.step()
  assert.ok(near(sequence.time, 0.1), `one step on (${sequence.time})`)
})

test('off, the animation banks still advance: they are the deformation’s', (t) => {
  const world = worldOf(t)
  const clock = createBankClock({
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      {
        bake: 0,
        looping: true,
        position: 0,
        playRate: 1,
        minScreenSize: 0,
        bounds: new Float64Array(6),
        mesh: 0,
      },
    ],
    pool: new Float32Array(0),
  })
  clock.own(world.arm)
  world.modules.page.set('animation', false)
  for (let f = 0; f < 3; f++) world.step()
  assert.ok(near(clock.time[0]!, 0.1), `its clock moved (${clock.time[0]})`)
})

test('the last world gone, a layered call fetches at once again', (t) => {
  const world = worldOf(t)
  world.modules.page.set('animation', false)
  world.modules.dispose()
  layered()
  assert.equal(world.fetched(), 1, 'no world stands still: the page’s call fetches')
})
