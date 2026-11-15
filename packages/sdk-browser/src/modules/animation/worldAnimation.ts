// A world's animation as its module runs it: what the world's step advances (`advanceAnimation`)
// and whether its frames wait for the mixers' rich update — the module on, its part `cinematics`
// for the sequences. The mixers and the sequences are the page's, made whatever any world says
// (`animation.createMixer`, `animation.sequence` name no world): a world whose module is off only
// stops advancing those under its scene, which hold their pose and go on from there when it is
// switched back on — no time they did not live is caught up. The rich update is the page's too:
// a call that asks it fetches it at once (`throughWorlds`), but while worlds exist and none runs
// its animation, the fetch is owed to the first that starts it.
import { advanceBankClocks } from '../../../../sdk-core/src/world/animation/bankClock.ts'
import {
  advanceMixers,
  mixersPlay,
  richUpdate,
} from '../../../../sdk-core/src/world/animation/mixer.ts'
import {
  advanceSequences,
  playingSequences,
} from '../../../../sdk-core/src/world/animation/sequenceSteps.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** What a world's animation module lets its frames do, read each frame. */
export interface AnimationRuns {
  /** Whether the module runs: the step advances the mixers, and a frame waits for the rich update
   *  a mixer asked (`frameFamilies.ts`). */
  readonly clips: boolean
  /** Whether its part `cinematics` runs too: the step moves the playing sequences. */
  readonly sequences: boolean
}

/** The worlds whose animation is made and not disposed, and how many of them run it. */
const worlds = { made: 0, running: 0 }
/** The rich update's fetch a call asked while worlds existed and none ran its animation, owed to
 *  the first that starts it; none otherwise. */
let owed: (() => void) | null = null
/** Each world's animation by its scene: what the physics, which holds the scene alone, reads of
 *  it (`animatesIn`). */
const ofScene = new WeakMap<Object3D, AnimationRuns>()

/** `fetch`, the rich update's family asked (`richUpdate.fetch`), through the worlds' switches: at
 *  once, unless worlds exist and none runs its animation — then owed to the first that starts it.
 *  A page that made no world fetches it at the call, as ever. */
export const throughWorlds = (fetch: () => void) => () => {
  if (worlds.made > 0 && worlds.running === 0) owed = fetch
  else fetch()
}

/** Whether the world whose scene is `scene` advances its mixers — a ragdoll's get-up plays its clip
 *  only there: true for a scene no world's animation holds, a page's own. */
export const animatesIn = (scene: Object3D) => ofScene.get(scene)?.clips ?? true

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
 * but where a fetch was owed. Held by the world's `scene`, if given, for the physics to read
 * (`animatesIn`).
 */
export function createWorldAnimation(ask: () => void, scene?: Object3D) {
  const runs = { clips: false, sequences: false }
  let started = false,
    alive = true
  worlds.made++
  if (scene) ofScene.set(scene, runs)
  const stop = () => {
    if (!runs.clips) return
    worlds.running--
    runs.clips = runs.sequences = false
  }
  return {
    runs: runs as AnimationRuns,
    /** The module started, or its part changed: the mixers advance, the sequences while
     *  `cinematics`; a rich update owed is fetched now, and a frame asked where what had stood
     *  still plays — none at the world's first start. */
    run(cinematics: boolean) {
      if (!alive) return
      const resumed =
        started &&
        ((!runs.clips && mixersPlay()) ||
          (cinematics && !runs.sequences && playingSequences.size > 0))
      if (!runs.clips) worlds.running++
      runs.clips = true
      runs.sequences = cinematics
      started = true
      // Owed while every world stood still, unless it arrived meanwhile (a ragdoll's family
      // installs it too).
      const fetch = owed
      owed = null
      if (richUpdate.asked) fetch?.()
      if (resumed) ask()
    },
    /** The module stopped: nothing advances, each mixer and sequence held where it stands. */
    stop,
    /** The world goes: stopped, and counted no more. */
    dispose() {
      if (!alive) return
      stop()
      alive = false
      worlds.made--
      if (scene) ofScene.delete(scene)
    },
  }
}

/** A world's animation (`createWorldAnimation`). */
export type WorldAnimation = ReturnType<typeof createWorldAnimation>
