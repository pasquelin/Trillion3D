/**
 * A ragdoll made in a session's module and let go of: its parts in body slots of the budget, one
 * RAGDOLL of its rig's words at the animation's pose, its body measured and its tuning, its first
 * drive; and back, every slot freed (REMOVE: the module takes the whole ragdoll out at the first)
 * and its bones given back to the animation.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { engineErrorOf } from '../../../../sdk-core/src/contracts/errorCodes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCollision } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATUS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { writeRagdoll } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  conjugateQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { animatesIn } from '../../modules/animation/engine.ts'
import type { SessionState } from '../session/sessionLink.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import { engineIdOf, type createSimulatedIds } from '../simulatedIds.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { createMade, showParts, writeDrive, writeTune, type Made } from './ragdollMade.ts'
import type { PartControl } from './ragdollParts.ts'
import { measureBody, pairsApart } from './ragdollMeasures.ts'
import { createRagdollPose } from './ragdollPose.ts'
import { createRagdollRig, type RagdollRig } from './ragdollRig.ts'
import { skeletonOf } from './ragdollSkeleton.ts'

/** What a session hands its ragdolls, and the page's waking messages it sent so far
 *  (`SessionState.wakes`): a frame's commands go in the next. */
export type RagdollParts = Pick<
  SessionParts,
  'writer' | 'bodies' | 'root' | 'budget' | 'invalidate' | 'failed'
> & { readonly s: Pick<SessionState, 'wakes'> }
type Ids = ReturnType<typeof createSimulatedIds<Made>>

/** The root's world scale, the mean of its three. */
function scaleOf(root: RagdollHandle['model']) {
  const { x, y, z } = worldPoseOf(root).scale
  return (Math.abs(x) + Math.abs(y) + Math.abs(z)) / 3
}

/** The rig of `r` on its root's skeleton, at its scale now, its rest turned as its bones' top
 *  parent stands (`RagdollRig.top`): what its body is measured and its guides drawn from. */
export function scaledRigOf(r: Pick<RagdollHandle, 'model' | 'asset'>) {
  const scale = scaleOf(r.model)
  return { scale, rig: createRagdollRig(skeletonOf(r.model), r.asset, scale, r.model) }
}

/** `r`'s rig (`scaledRigOf`) and the pose it is read, targeted and drawn by. */
function rigOf(r: Pick<RagdollHandle, 'model' | 'asset'>) {
  const { scale, rig } = scaledRigOf(r)
  return { scale, rig, pose: createRagdollPose(rig, r.model) }
}

/** The measures of `r`'s body (`ragdollMeasures.ts`) from its `rig` at `scale`, along its model's
 *  up. */
function measured(r: Pick<RagdollHandle, 'model' | 'asset'>, rig: RagdollRig, scale: number) {
  const up = rotateByQuaternion(new Float64Array(3), worldPoseOf(r.model).quaternion, 0, 1, 0)
  return measureBody({ parts: r.asset.parts, rest: rig.rest, scale, up })
}

/** The measures of `r`'s body as it stands now, made or not (`Ragdoll.measures`). */
export function measuresOf(r: Pick<RagdollHandle, 'model' | 'asset'>) {
  const { scale, rig } = scaledRigOf(r)
  return measured(r, rig, scale)
}

/** The pairs of `r`'s parts its make keeps apart, by rank (`pairsApart`, `Ragdoll.partsApart`):
 *  read at rest on its skeleton, the same at any scale. */
export function apartOf(r: Pick<RagdollHandle, 'model' | 'asset'>) {
  const { scale, rig } = scaledRigOf(r)
  return pairsApart({ parts: r.asset.parts, rest: rig.rest, scale })
}

/** `r`'s parts framed where its animation holds them, at its root's scale: a ragdoll none of whose
 *  bodies stood yet is struck where it is drawn (`Ragdoll.hit`). Its pose is made once for what it
 *  is made of (`RagdollHandle._framer`), read anew each call. */
export function frameOnAnimation(r: RagdollHandle) {
  const pose = (r._framer ??= rigOf(r).pose)
  pose.read()
  pose.target()
  for (let k = 0; k < r.parts.length; k++) {
    const { position, quaternion } = r.parts[k]
    position.fromArray(pose.targets, k * PART_POSE_WORDS)
    quaternion.fromArray(pose.targets, k * PART_POSE_WORDS + 3)
  }
  r._scale = scaleOf(r.model)
}

/** A body slot for each part of `r`; `null`, none held, past the budget (told to `failed`). */
function claimParts({ bodies, failed }: RagdollParts, r: RagdollHandle) {
  const engines: number[] = []
  try {
    for (let k = 0; k < r.asset.parts.length; k++)
      engines.push(bodies.claim(0, 0, { model: r.model, ragdoll: r }))
    return engines
  } catch (error) {
    // The slots claimed so far hold no body yet: let go of quietly.
    for (const engine of engines) bodies.release(engine & BODY_INDEX, false)
    failed(error as EngineError)
    return null
  }
}

/** Scratch of `carried`: the turn from a part's animated frame to its body's, and a vector. */
const turn = new Float64Array(4),
  back = new Float64Array(4),
  offset = new Float64Array(3)

/** Part `k`'s frame in `now` carried as part `ref`'s is: the animated frame (`targets`) turned and
 *  moved as `ref`'s body stands from its own — where `k` hangs from it as the animation holds it. */
function carried(now: Float32Array, targets: Float32Array, k: number, ref: number) {
  const [o, r] = [k * PART_POSE_WORDS, ref * PART_POSE_WORDS]
  conjugateQuaternion(back, targets.subarray(r + 3, r + 7))
  multiplyQuaternion(turn, now.subarray(r + 3, r + 7), back)
  const [x, y, z] = [0, 1, 2].map((i) => targets[o + i] - targets[r + i])
  rotateByQuaternion(offset, turn, x, y, z)
  for (let i = 0; i < 3; i++) now[o + i] = now[r + i] + offset[i]
  multiplyQuaternion(back, turn, targets.subarray(o + 3, o + 7))
  normalizeQuaternion(back)
  now.set(back, o + 3)
}

/** Whether `r`, `'active'`, had its root's target carried past its `tuning.body.teleport` legs to
 *  `targets` since its last made ragdoll was let go of: the page moved its model, and its bodies
 *  are put there at once, as a pose carrying them so far puts them (`ragdoll.cpp` pose) — a limp
 *  one keeps where it lies. Its body measured as it is made (`measures`). */
function carriedAway(r: RagdollHandle, targets: Float32Array) {
  const { root } = r._dropped
  const by = length3(targets[0] - root[0], targets[1] - root[1], targets[2] - root[2])
  return r.mode === 'active' && by > r.tuning.body.teleport * r.measures.leg
}

/** The status `r`'s bodies are made with where they stood (RAGDOLL's `status`): the one they had —
 *  one at rest lies on at rest —, but for a sleep the level of detail put them in, which is no
 *  rest: one let go of in its fall falls on. */
const statusHeld = (r: RagdollHandle) =>
  r._dropped.demoted ? r._status & ~RAGDOLL_STATUS.asleep : r._status

/** Whether `part` stands where its body was — framed by it, not torn off —: made again, its new
 *  body is made there and goes on from that one (`framesNow`, `goesOnFrom`). */
const placed = (part: PartControl) => part._framed && !part.torn

/** Where `r`'s bodies are made: where its parts stand when they were shown (`_shown`: simulated, or
 *  a get-up's set on its ground) and it is neither asked `'animated'` (`_recover`) nor carried away
 *  (`carriedAway`) since, else on the animation (`targets`), `PART_POSE_WORDS` a part. A part no
 *  body framed — a bone an asset swapped in gave a part (`setAsset`) — or a part torn off, which the
 *  rig made again holds whole, hangs from its nearest framed part above it, or, for the root, from
 *  the first framed part, as the animation holds it: never joined to its parent across the gap it
 *  lies at. */
function framesNow(r: RagdollHandle, targets: Float32Array) {
  const framed = r.parts.findIndex(placed)
  const asked = r.mode === 'animated' && r._recover !== null
  if (!r._shown || asked || framed < 0 || carriedAway(r, targets)) return targets
  const now = new Float32Array(targets.length)
  r.parts.forEach((part, k) => {
    if (!placed(part)) return
    now.set(part.position.elements, k * PART_POSE_WORDS)
    now.set(part.quaternion.elements, k * PART_POSE_WORDS + 3)
  })
  // Parents first: the part above an unframed one holds its frame by the time it is carried.
  r.parts.forEach((part, k) => {
    const parent = r.asset.parts[k].parent
    if (!placed(part)) carried(now, targets, k, parent >= 0 ? parent : framed)
  })
  return now
}

/** The body each of `r`'s parts goes on from (RAGDOLL's `RAGDOLL_PART_AT.was`), made where its
 *  bodies stood (`start`, not the animation's `targets`): the engine id of the body at its bone in
 *  the ragdoll let go of before it (`dropMade`), for a part standing where that body was
 *  (`placed`) — its motion, and that ragdoll's phase and status, carried on by the module
 *  (`ragdoll.cpp` make) —; `NO_INDEX` for any other, which moves as its parent does there. None,
 *  every part `NO_INDEX`, for a ragdoll made on its animation or none let go of to make again. */
function goesOnFrom(r: RagdollHandle, start: Float32Array, targets: Float32Array) {
  const { bodies } = r._dropped
  if (!bodies || start === targets) return undefined
  return r.parts.map((part) => (placed(part) ? (bodies.get(part.bone) ?? NO_INDEX) : NO_INDEX))
}

/** What `r` is made of, read before anything of the session is taken: its rig and its pose at the
 *  animation's, its collision's filter; `null`, told to `failed`, for a ragdoll its root no longer
 *  makes — a skin taken from under a raw root, a collision of no profile, no filter left —: a
 *  session leaves out what does not read, and goes on. */
function readMade({ writer, failed }: RagdollParts, r: RagdollHandle) {
  try {
    const rigged = rigOf(r)
    rigged.pose.read()
    rigged.pose.target()
    return { ...rigged, filter: writer.filter(resolveCollision(r.collision, 'ragdoll'), false) }
  } catch (error) {
    failed(engineErrorOf(error, 'PHYSICS_FAILED', 'A ragdoll was left out'))
    return null
  }
}

/** Makes `r` in the module under an id of `ids`; `null` for one that does not read (`readMade`),
 *  or past the budget. */
export function makeMade(c: RagdollParts, ids: Ids, r: RagdollHandle): Made | null {
  const { writer } = c
  const read = readMade(c, r)
  if (!read) return null
  const { scale, rig, pose, filter } = read
  const engines = claimParts(c, r)
  if (!engines) return null
  pose.drawsOver(true)
  // Measured first: how far its model may be carried is counted in its legs (`carriedAway`).
  r._measures = measured(r, rig, scale)
  const start = framesNow(r, pose.targets)
  const idOf = (node: Object3D) => engineIdOf(c.bodies, node)
  const made = createMade(r, -1, { engines, idOf }, rig, pose, start)
  made.id = ids.take(made)
  made.filter = filter
  // Made where its bodies stood, it hands them the status they had (`statusHeld`), each going on
  // from its body there (`goesOnFrom`).
  const status = start === pose.targets ? 0 : statusHeld(r)
  const was = goesOnFrom(r, start, pose.targets)
  writeRagdoll(writer, made.id, { filter, status }, rig.words(engines, start, pose.targets, was))
  writeTune(made, writer)
  writeDrive(made, writer)
  r._reach.remade()
  r._acts.remade()
  r._scale = scale
  r._session = made.link = { invalidate: c.invalidate, animates: () => animatesIn(c.root) }
  r._engines = engines
  // Its bodies stand: its parts are framed by them from now on.
  r._framer = null
  showParts(made)
  return made
}

/** Lets go of `made`, to make it `again` or for good: its slots freed, its id given back; what its
 *  next make is measured against and goes on from kept on its ragdoll (`_dropped`), its bones the
 *  animation's again — but for a ragdoll another world made since (its root moved into that
 *  world's scene, which reconciled first), whose link (`_session`), bodies, bones and status are
 *  that world's. */
export function dropMade({ bodies }: RagdollParts, ids: Ids, made: Made, again: boolean) {
  const { ragdoll } = made
  for (const engine of made.engines) bodies.release(engine & BODY_INDEX)
  ids.release(made.id)
  if (ragdoll._session && ragdoll._session !== made.link) return
  ragdoll._dropped.root.set(made.pose.targets.subarray(0, 3))
  ragdoll._dropped.demoted = made.demoted
  // Its asset's bones as it was made with them: an asset swapped since names others.
  ragdoll._dropped.bodies = again
    ? new Map(made.rig.asset.parts.map(({ bone }, k) => [bone, made.engines[k]]))
    : null
  // A root destroyed has no bone to give back.
  if (made.ragdoll.model._alive) {
    made.pose.read()
    made.pose.restore()
  }
  made.pose.drawsOver(false)
  ragdoll._session = null
  ragdoll._engines = null
  ragdoll._demoted = false
  ragdoll._unmade(again)
}
