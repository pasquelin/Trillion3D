// A world's animation as its module runs it: what the world's step advances (`advanceAnimation`)
// and whether its frames wait for the mixers' rich update — the module on, its part `cinematics`
// for the sequences. The mixers and the sequences are the page's, made whatever any world says
// (`animation.createMixer`, `animation.sequence` name no world): a world whose module is off only
// stops advancing those under its scene, which hold their pose and go on from there when it is
// switched back on — no time they did not live is caught up. The rich update is the page's too:
// a call that asks it fetches it at once, but the ask of a mixer under the scene of a world whose
// animation is off is held by that world (`holdsRich`), and asked again at its start.
import { advanceBankClocks } from '../../../../sdk-core/src/world/animation/bankClock.ts'
import {
  advanceMixers,
  askRich,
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

/** A world's animation as its scene keeps it: what it lets its frames do, and the mixers under its
 *  scene whose ask of the rich update it holds while it is off. */
type Kept = { readonly runs: AnimationRuns; readonly held: Set<Mixer> }
/** Each world's animation by its scene: what the mixers' asks (`holdsRich`) and the physics, which
 *  holds the scene alone (`animatesIn`), read of it. */
const ofScene = new WeakMap<Object3D, Kept>()

/** Whether the world whose scene is `scene` advances its mixers — a ragdoll's get-up plays its clip
 *  only there: true for a scene no world's animation holds, a page's own. */
export const animatesIn = (scene: Object3D) => ofScene.get(scene)?.runs.clips ?? true

/** Whether the ask of `mixer` for the rich update (`richUpdate.held`) is held: its root hangs under
 *  the scene of a world whose animation is off, which keeps it to ask again at its start. A mixer
 *  under no world's scene, or under one that animates, is held by none: it fetches at once. */
function holdsRich(mixer: Mixer) {
  let top: Object3D = mixer.root
  while (top.parent) top = top.parent
  const kept = ofScene.get(top)
  if (!kept || kept.runs.clips) return false
  kept.held.add(mixer)
  return true
}

/** Asks again what `held` held, each mixer let go before its ask, judged where it stands now — never
 *  held again here: its world runs, or is forgotten by its scene. Nothing is made, an empty `held`
 *  at a start among them. */
function askAgain(held: Set<Mixer>) {
  for (const mixer of held) {
    held.delete(mixer)
    askRich(mixer)
  }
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
 * but where a mixer under its scene asked the rich update while it was off. Held by the world's
 * `scene`, for the mixers' asks and the physics to read.
 */
export function createWorldAnimation(ask: () => void, scene: Object3D) {
  const runs = { clips: false, sequences: false }
  const held = new Set<Mixer>()
  let started = false,
    alive = true
  const under = (sequence: SequenceStep) => hangsUnder(sequence.root, scene)
  ofScene.set(scene, { runs, held })
  richUpdate.held = holdsRich
  const stop = () => {
    runs.clips = runs.sequences = false
  }
  return {
    runs: runs as AnimationRuns,
    /** The module started, or its part changed: the mixers advance, the sequences while
     *  `cinematics`; what a mixer under its scene asked while it was off is asked now, and a frame
     *  asked where what had stood still plays — none at the world's first start. */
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
      askAgain(held)
      if (resumed) ask()
    },
    /** The module stopped: nothing advances, each mixer and sequence held where it stands. */
    stop,
    /** The world goes: stopped, and forgotten by its scene. What it held of a mixer still under
     *  its scene goes with the scene; a mixer the page moved out of it meanwhile asks again where
     *  it stands — at once, or held by the world whose scene holds it now. */
    dispose() {
      if (!alive) return
      stop()
      alive = false
      ofScene.delete(scene)
      for (const mixer of held) if (hangsUnder(mixer.root, scene)) held.delete(mixer)
      askAgain(held)
    },
  }
}

/** A world's animation (`createWorldAnimation`). */
export type WorldAnimation = ReturnType<typeof createWorldAnimation>
