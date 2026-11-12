// ROOT MOTION: the motion of a mixer's root bone (`Mixer.rootBone`) taken out of the pose of each
// action that asks it (`Action.rootMotion`) and given to the page (`Mixer.rootMotion`) or to the
// mixer's root (`Mixer.applyRootMotion`) — Unreal's root motion (`UAnimSequence::ExtractRootMotion`,
// `FRootMotionMovementParams`). The bone is locked to its clip's first key (Unreal's
// `ERootMotionRootLock::AnimFirstFrame`); each stretch the clock passes is read as the bone's move
// seen from where it stood, so a turn of the clip turns the moves after it; the actions' moves are
// blended by their weights and layers as their poses are, the rest topped up by no move.
import {
  conjugateQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import type { TrackBinding } from './clip.ts'
import { sample, sampleAt } from './sample.ts'
import { CLIP_AT, START, STOP, handed } from './handOver.ts'
import type { Action } from './mixer.ts'
import type { RootTake } from './rootTake.ts'
import type { Object3D } from '../object/object3d.ts'

/** The updates of the rich kind (`mixerRich.ts`), counted across the mixers: the update a root
 *  take's move, or a layer's sums, belongs to. */
export const richClock = { frame: 0 }

/** A move: a position's three numbers then a quaternion's four, and a view of the quaternion. */
export type Move = { readonly all: Float64Array; readonly turn: Float64Array }
/** A move that goes nowhere. */
export function stillMove(): Move {
  const all = new Float64Array([0, 0, 0, 0, 0, 0, 1])
  return { all, turn: all.subarray(3) }
}

/** What a take keeps of its bone's move (`RootTake.stretch`), made on its clock's first move. */
export type Stretch = {
  /** One sample of each track, read without moving the pose's own bindings. */
  scratch: [TrackBinding, TrackBinding]
  /** The bone's rotation at the clip's first key: the lock the pose keeps. */ lock: Float64Array
  /** The bone at both ends of a stretch. */ at: Move
  to: Move
  /** This frame's move, and the update it belongs to (`richClock`). */
  move: Move
  frame: number
}

const scratchOf = (size: number): TrackBinding => ({
  owner: {},
  field: '',
  key: 0,
  value: new Float64Array(size),
})

/** `take`'s stretch state, made once for `action`'s clip. */
function stretchOf(take: RootTake, action: Action): Stretch {
  if (take.stretch) return take.stretch
  const made: Stretch = {
    scratch: [scratchOf(3), scratchOf(4)],
    lock: new Float64Array([0, 0, 0, 1]),
    at: stillMove(),
    to: stillMove(),
    move: stillMove(),
    frame: -1,
  }
  if (take.quaternion >= 0) {
    const tr = action.clip.tracks[take.quaternion]
    made.lock.set(sample(tr, tr.times[0] ?? 0, made.scratch[1]))
  }
  take.stretch = made
  return made
}

/** `take`'s move of this update (`richClock`); `null` when its clock stood still. */
export function moveOf(take: RootTake): Move | null {
  const stretch = take.stretch
  return stretch?.frame === richClock.frame ? stretch.move : null
}

/** The bone's pose at clip time `handed[CLIP_AT]` (`handOver.ts`) into `out`: a missing track
 *  stands still. */
function boneAt(take: RootTake, { scratch }: Stretch, action: Action, out: Move) {
  const tracks = action.clip.tracks
  // Neither sample writes the time the other reads (`sampleAt`).
  if (take.position >= 0) out.all.set(sampleAt(tracks[take.position], scratch[0]))
  else out.all.fill(0, 0, 3)
  if (take.quaternion >= 0) out.turn.set(sampleAt(tracks[take.quaternion], scratch[1]))
  else out.turn.set(STILL_TURN)
}
const STILL_TURN = [0, 0, 0, 1]
const qa = new Float64Array(4),
  qb = new Float64Array(4),
  qc = new Float64Array(4),
  step = new Float64Array(3)

/**
 * Adds the stretch of `action`'s clip from clip time `a` to `b` — `handed[START]` and
 * `handed[STOP]` (`handOver.ts`) — to the move of this frame of its root take `take`, in the frame
 * of the bone locked at its first key `L`: from the bone at `a` (`p₀, q₀`) to the bone at `b`
 * (`p₁, q₁`), `Δp = L · q₀⁻¹ · (p₁ − p₀)` and `Δq = L · q₀⁻¹ · q₁ · L⁻¹`, composed after the
 * stretches before it this frame (Unreal's `GetRelativeTransform` of the two ends).
 */
export function takeStretch(take: RootTake, action: Action) {
  const a = handed[START],
    b = handed[STOP],
    stretch = stretchOf(take, action),
    { move, at, to, lock } = stretch,
    frame = richClock.frame
  if (stretch.frame !== frame) {
    move.all.set(STILL)
    stretch.frame = frame
  }
  handed[CLIP_AT] = a
  boneAt(take, stretch, action, at)
  handed[CLIP_AT] = b
  boneAt(take, stretch, action, to)
  multiplyQuaternion(qb, lock, conjugateQuaternion(qa, at.turn))
  rotateByQuaternion(step, qb, to.all[0] - at.all[0], to.all[1] - at.all[1], to.all[2] - at.all[2])
  multiplyQuaternion(qa, qb, to.turn)
  multiplyQuaternion(qb, qa, conjugateQuaternion(qc, lock))
  composeMove(move, step, qb)
}
const STILL = [0, 0, 0, 0, 0, 0, 1]

/** Composes the move of position `all` and turn `turn` after the moves `into` holds, as one: the
 *  step turned by their turn and added, the turns multiplied — a stretch after the stretches
 *  before it (`takeStretch`), an update's root motion after the updates before it. */
export function composeMove(into: Move, all: ArrayLike<number>, turn: ArrayLike<number>) {
  rotateByQuaternion(shifted, into.turn, all[0], all[1], all[2])
  into.all[0] += shifted[0]
  into.all[1] += shifted[1]
  into.all[2] += shifted[2]
  into.turn.set(normalizeQuaternion(multiplyQuaternion(composed, into.turn, turn)))
}
const shifted = new Float64Array(3),
  composed = new Float64Array(4)

/**
 * `move`, in the frame of `bone`'s parent, seen from `root`'s own frame instead: through each node
 * from the bone's parent up to `root`, its scale and its turn. Written back into `move`.
 */
export function moveIntoRoot(move: Move, bone: Object3D | null, root: Object3D) {
  const { all, turn } = move
  for (let node = bone?.parent ?? null; node && node !== root; node = node.parent) {
    const s = node.scale,
      r = node.quaternion
    qc[0] = r.x
    qc[1] = r.y
    qc[2] = r.z
    qc[3] = r.w
    rotateByQuaternion(step, qc, all[0] * s.x, all[1] * s.y, all[2] * s.z)
    all.set(step)
    multiplyQuaternion(qa, qc, turn)
    multiplyQuaternion(turn, qa, conjugateQuaternion(qb, qc))
  }
  return move
}
