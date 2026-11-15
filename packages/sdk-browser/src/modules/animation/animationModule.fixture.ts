// What the animation module's tests share: a page whose graph family is never loaded, its worlds
// each with its modules, frames on a fixed step of 0.1 s and a scene holding `arm`, the clip and the
// sequence they play, and a call that asks the mixers' rich update.
import type { TestContext } from 'node:test'
import {
  advanceMixers,
  richUpdate,
  type Mixer,
} from '../../../../sdk-core/src/world/animation/mixer.ts'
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

/** Whether `value` is `expected` to a billionth. */
export const near = (value: number, expected: number) => Math.abs(value - expected) < 1e-9

/** A call that asks the mixers' rich update — a fade out — on a mixer of `root`, played. */
export function layered(root: Object3D) {
  const mixer = animation.createMixer(root)
  mixer.play(slide).fadeOut(0.5)
  return mixer
}

/** A world of the page: its modules, its scene holding `arm`, what it asked of a frame, its step,
 *  whether its frame waits for the rich update, and what it plays — stopped after the test, so no
 *  other test sees it playing. */
function worldIn(t: TestContext) {
  const told = { frames: 0 }
  const scene = new Object3D(),
    arm = new Object3D()
  arm.name = 'arm'
  scene.add(arm)
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    animation: createWorldAnimation(() => void told.frames++, scene),
  })
  const frames = createWorldFrames(undefined, 100) // its fixed step in milliseconds: 0.1 s
  const mixers: Mixer[] = [],
    sequences: Sequence[] = []
  t.after(() => {
    modules.dispose()
    for (const mixer of mixers) mixer.stopAll()
    advanceMixers(scene, 0) // each stopped mixer leaves the playing ones
    for (const sequence of sequences) sequence.pause()
    // A mixer still fading asked once more as it was advanced, its world gone: nothing asked
    // outlives the test.
    richUpdate.asked = false
  })
  return {
    modules,
    scene,
    arm,
    told,
    step: () => frames.step(null, scene, null, modules.animation),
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
    /** A layered call on a mixer of a node of its own under the scene (`layered`); the mixer. */
    layered() {
      const node = new Object3D()
      scene.add(node)
      const mixer = layered(node)
      mixers.push(mixer)
      return mixer
    },
  }
}

/** The page: the times it fetched the graph's family (`families.animationGraph.get`, mocked: never
 *  loaded), and its worlds (`world`). Nothing asked of the rich update outlives a test. */
export function pageOf(t: TestContext) {
  t.mock.method(performance, 'now', () => 1000)
  const fetches = t.mock.method(families.animationGraph, 'get', () => undefined)
  richUpdate.asked = false
  t.after(() => void (richUpdate.asked = false))
  return { fetched: () => fetches.mock.callCount(), world: () => worldIn(t) }
}

/** The page with one world. */
export function worldOf(t: TestContext) {
  const page = pageOf(t)
  return { ...page.world(), fetched: page.fetched }
}
