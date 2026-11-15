// A world's animation as its module runs it: what the world's step advances (`advanceAnimation`)
// and whether its frames wait for the mixers' rich update — the module on, its part `cinematics`
// for the sequences. The mixers and the sequences are the page's, made whatever any world says
// (`animation.createMixer`, `animation.sequence` name no world): a world whose module is off only
// stops advancing those under its scene, which hold their pose and go on from there when it is
// switched back on — no time they did not live is caught up. The rich update is the page's too:
// a call that asks it fetches it at once, but the ask of a mixer under the scene of a world whose
// animation is off is held by that world (`holdsRich`) — kept nowhere: the mixer asks again at its
// next call or update, and the world's start asks for the mixers playing under its scene that need
// it (`askRichUnder`).
import { advanceBankClocks } from '../../../../sdk-core/src/world/animation/bankClock.ts'
import {
  advanceMixers,
  askRichUnder,
  mixersPlayUnder,
  richUpdate,
  type Mixer,
} from '../../../../sdk-core/src/world/animation/mixer.ts'
import {
  advanceSequences,
  playingSequences,
  type SequenceStep,
} from '../../../../sdk-core/src/world/animation/sequenceSteps.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'

/** What a world's animation module lets its frames do, read each frame. */
export interface AnimationRuns {
  /** Whether the module runs: the step advances the mixers, and a frame waits for the rich update
   *  a mixer asked (`frameFamilies.ts`). */
  readonly clips: boolean
  /** Whether its part `cinematics` runs too: the step moves the playing sequences. */
  readonly sequences: boolean
}

/** Each world's animation by its scene: what the mixers' asks (`holdsRich`) and the physics, which
 *  holds the scene alone (`animatesIn`), read of it. */
const ofScene = new WeakMap<Object3D, AnimationRuns>()

/** Whether the world whose scene is `scene` advances its mixers — a ragdoll's get-up plays its clip
 *  only there: true for a scene no world's animation holds, a page's own. */
export const animatesIn = (scene: Object3D) => ofScene.get(scene)?.clips ?? true

/** Whether the ask of `mixer` for the rich update (`richUpdate.held`) is held: its root hangs under
 *  the scene of a world whose animation is off. Nothing keeps it: the mixer asks again at its next
 *  call or update, and the world's start asks for those playing under its scene (`askRichUnder`).
 *  A mixer under no world's scene, or under one that animates, is held by none: it fetches at
 *  once. */
function holdsRich(mixer: Mixer) {
  let top: Object3D = mixer.root
  while (top.parent) top = top.parent
  return ofScene.get(top)?.clips === false
}

/** Whether a frame of the world `runs` lets waits for the mixers' rich update (`frameFamilies.ts`):
 *  a mixer asked it, and the world's animation runs — a world that says nothing waits, as ever. */
export const waitsForRich = (runs: AnimationRuns | undefined) =>
  richUpdate.asked && runs?.clips !== false

/**
 * What a world's step advances of the animation, `seconds` on, as `runs` lets it — all of it
 * without (a world that says nothing): the playing sequences under `scene` first, while its part
 * `cinematics` runs, then its mixers while the module runs — off, the clocks of the animation
 * banks alone, the deformation's (`advanceBankClocks`). Whether one still moves.
 */
export function advanceAnimation(
  runs: AnimationRuns | undefined,
  scene: Object3D,
  seconds: number,
) {
  const sequenced = runs?.sequences !== false && advanceSequences(scene, seconds)
  const clips =
    runs?.clips === false ? advanceBankClocks(scene, seconds) : advanceMixers(scene, seconds)
  return clips || sequenced
}

/**
 * A world's animation, which its animation module runs (`run`, at its start and as its part
 * changes) and stops (`stop`), a frame asked through `ask` where a start finds what it stopped
 * still playing; `dispose` when the world goes. Its start fetches nothing and allocates nothing
 * but where a mixer playing under its scene needs the rich update. Held by the world's `scene`, for
 * the mixers' asks and the physics to read.
 */
export function createWorldAnimation(ask: () => void, scene: Object3D) {
  const runs = { clips: false, sequences: false }
  let started = false,
    alive = true
  const under = (sequence: SequenceStep) => hangsUnder(sequence.root, scene)
  ofScene.set(scene, runs)
  richUpdate.held = holdsRich
  const stop = () => {
    runs.clips = runs.sequences = false
  }
  return {
    runs: runs as AnimationRuns,
    /** The module started, or its part changed: the mixers advance, the sequences while
     *  `cinematics`; the rich update is asked ahead of its first step where a mixer playing under
     *  its scene needs it, and a frame asked where what had stood still plays — none at the world's
     *  first start. */
    run(cinematics: boolean) {
      if (!alive) return
      // What plays under its scene alone: another world's loop is that world's to draw.
      const resumed =
        started &&
        ((!runs.clips && mixersPlayUnder(scene)) ||
          (cinematics && !runs.sequences && playingSequences.some(under)))
      runs.clips = true
      runs.sequences = cinematics
      started = true
      askRichUnder(scene)
      if (resumed) ask()
    },
    /** The module stopped: nothing advances, each mixer and sequence held where it stands. */
    stop,
    /** The world goes: stopped, and forgotten by its scene. It kept no mixer's ask: one the page
     *  moved out of its scene asks again at its next call or update, where it stands. */
    dispose() {
      if (!alive) return
      stop()
      alive = false
      ofScene.delete(scene)
    },
  }
}

/** A world's animation (`createWorldAnimation`). */
export type WorldAnimation = ReturnType<typeof createWorldAnimation>
