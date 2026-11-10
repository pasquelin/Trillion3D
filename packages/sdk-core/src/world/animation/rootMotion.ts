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
import { sample } from './sample.ts'
import type { Action } from './mixer.ts'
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

/** What an action taking root motion keeps of its clip's root bone, found once a bone name. */
export type RootTake = {
  /** The bone it was found for (`Mixer.rootBone`). */ bone: string
  /** The clip's track of the bone's position and of its quaternion, by rank; -1, none. */
  position: number
  quaternion: number
  /** One sample of each, read by a stretch without moving the pose's own bindings. */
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

/** `action`'s take of its mixer's root bone, found again when the bone's name changed; `null`
 *  while the mixer names none or the clip moves it by no track. */
export function rootTakeOf(action: Action): RootTake | null {
  const bone = action.mixer.rootBone
  if (bone === null) return null
  let take = action._root as RootTake | undefined
  if (!take || take.bone !== bone) {
    const tracks = action.clip.tracks,
      find = (field: string) => tracks.findIndex((tr) => tr.name === `${bone}.${field}`)
    const found: RootTake = {
      bone,
      position: find('position'),
      quaternion: find('quaternion'),
      scratch: [scratchOf(3), scratchOf(4)],
      lock: new Float64Array([0, 0, 0, 1]),
      at: stillMove(),
      to: stillMove(),
      move: stillMove(),
      frame: -1,
    }
    if (found.quaternion >= 0) {
      const tr = tracks[found.quaternion]
      found.lock.set(sample(tr, tr.times[0] ?? 0, found.scratch[1]))
    }
    action._root = take = found
  }
  return take.position < 0 && take.quaternion < 0 ? null : take
}

/** The bone's pose at clip time `t` into `out`: a missing track stands still. */
function boneAt(take: RootTake, action: Action, t: number, out: Move) {
  const tracks = action.clip.tracks
  if (take.position >= 0) out.all.set(sample(tracks[take.position], t, take.scratch[0]))
  else out.all.fill(0, 0, 3)
  if (take.quaternion >= 0) out.turn.set(sample(tracks[take.quaternion], t, take.scratch[1]))
  else out.turn.set(STILL_TURN)
}
const STILL_TURN = [0, 0, 0, 1]
const qa = new Float64Array(4),
  qb = new Float64Array(4),
  qc = new Float64Array(4),
  step = new Float64Array(3)

/**
 * Adds the stretch of `action`'s clip from clip time `a` to `b` to its move of this frame, in the
 * frame of the bone locked at its first key `L`: from the bone at `a` (`p₀, q₀`) to the bone at `b`
 * (`p₁, q₁`), `Δp = L · q₀⁻¹ · (p₁ − p₀)` and `Δq = L · q₀⁻¹ · q₁ · L⁻¹`, composed after the
 * stretches before it this frame (Unreal's `GetRelativeTransform` of the two ends).
 */
export function takeStretch(action: Action, a: number, b: number) {
  const take = rootTakeOf(action)
  if (!take) return
  const { move, at, to, lock } = take,
    frame = richClock.frame
  if (take.frame !== frame) {
    move.all.set(STILL)
    take.frame = frame
  }
  boneAt(take, action, a, at)
  boneAt(take, action, b, to)
  multiplyQuaternion(qb, lock, conjugateQuaternion(qa, at.turn))
  rotateByQuaternion(step, qb, to.all[0] - at.all[0], to.all[1] - at.all[1], to.all[2] - at.all[2])
  multiplyQuaternion(qa, qb, to.turn)
  multiplyQuaternion(qb, qa, conjugateQuaternion(qc, lock))
  // After the stretches before it: the step turned by their turn, the turns composed.
  rotateByQuaternion(step, move.turn, step[0], step[1], step[2])
  move.all[0] += step[0]
  move.all[1] += step[1]
  move.all[2] += step[2]
  move.turn.set(normalizeQuaternion(multiplyQuaternion(qa, move.turn, qb)))
}
const STILL = [0, 0, 0, 0, 0, 0, 1]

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
