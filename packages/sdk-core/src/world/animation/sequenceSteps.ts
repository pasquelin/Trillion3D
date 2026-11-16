// The playing sequences a world's frame moves before its clips: the one hook the sequence player, fetched
// with the cinematics family on first use, needs in the core. A sequence joins while it plays and
// leaves when it stops; a frame with none walks an empty set.
import { rootHeldList } from './rootHeld.ts'
import type { Object3D } from '../object/object3d.ts'
import { hangsUnder } from '../object/hangsUnder.ts'

/** A playing sequence as a frame moves it: the node it plays under, its step, and its pause, which
 *  takes it out of the set (`Sequence`). */
export interface SequenceStep {
  readonly root: Object3D
  update(seconds: number): boolean
  pause(): void
}

/** Every sequence playing: what `advanceSequences` walks, in the order they began to play, each
 *  held by its root (`rootHeldList`): a closed world's scene let go takes its sequences with it. */
export const playingSequences = rootHeldList((step: SequenceStep) => step.root)
/** The sequences a walk moves, copied first: a step may stop or start one. */
const stepping: SequenceStep[] = []

/**
 * Moves each playing sequence whose root hangs under `scene` by `seconds`, before the scene's
 * clips advance — an animation track's actions then pose in this same frame. A sequence whose root
 * was destroyed is paused. True while one of them still plays.
 */
export function advanceSequences(scene: Object3D, seconds: number) {
  if (playingSequences.size === 0) return false
  const from = stepping.length
  let playing = false
  try {
    const to = playingSequences.copyInto(stepping, from)
    for (let i = from; i < to; i++) {
      const sequence = stepping[i]
      if (sequence.root._alive === false) sequence.pause()
      else if (hangsUnder(sequence.root, scene)) playing = sequence.update(seconds) || playing
    }
  } finally {
    stepping.length = from
  }
  return playing
}
