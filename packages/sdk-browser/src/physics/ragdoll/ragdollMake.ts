/**
 * A ragdoll made in a session's module and let go of: its parts in body slots of the budget, one
 * RAGDOLL of its rig's words at the animation's pose, its first drive; and back, every slot freed
 * (REMOVE: the module takes the whole ragdoll out at the first) and its bones given back to the
 * animation.
 */
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { resolveCollision } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { writeRagdoll } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import type { createSimulatedIds } from '../simulatedIds.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { createMade, showParts, writeDrive, type Made } from './ragdollMade.ts'
import { createRagdollPose } from './ragdollPose.ts'
import { createRagdollRig } from './ragdollRig.ts'

/** What a session hands its ragdolls. */
export type RagdollParts = Pick<
  SessionParts,
  'writer' | 'bodies' | 'root' | 'budget' | 'invalidate' | 'failed'
>
type Ids = ReturnType<typeof createSimulatedIds<Made>>

/** The model's world scale, the mean of its three. */
function scaleOf(model: RagdollHandle['model']) {
  const { x, y, z } = worldPoseOf(model).scale
  return (Math.abs(x) + Math.abs(y) + Math.abs(z)) / 3
}

/** The rig and pose of `r` on its model, at its scale now, its rest turned as its bones' top
 *  parent stands. */
export function rigOf(r: Pick<RagdollHandle, 'model' | 'asset'>) {
  const scale = scaleOf(r.model)
  const top = r.model.bone(r.asset.parts[0].bone)?.parent ?? r.model
  const rig = createRagdollRig(r.model, r.asset, scale, worldPoseOf(top).quaternion)
  return { scale, rig, pose: createRagdollPose(rig, r.model) }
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

/** Where `r`'s bodies are made: where its parts stand when they were simulated (made again),
 *  else on the animation (`targets`), `PART_POSE_WORDS` a part. */
function framesNow(r: RagdollHandle, targets: Float32Array) {
  if (!r._shown) return targets
  const now = new Float32Array(targets.length)
  r.parts.forEach(({ position, quaternion }, k) => {
    now.set(position.elements, k * PART_POSE_WORDS)
    now.set(quaternion.elements, k * PART_POSE_WORDS + 3)
  })
  return now
}

/** Makes `r` in the module under an id of `ids`; `null` past the budget. */
export function makeMade(c: RagdollParts, ids: Ids, r: RagdollHandle): Made | null {
  const { writer } = c
  const { scale, rig, pose } = rigOf(r)
  pose.read()
  pose.target()
  const engines = claimParts(c, r)
  if (!engines) return null
  const start = framesNow(r, pose.targets)
  const made = createMade(r, -1, engines, rig, pose, start)
  made.id = ids.take(made)
  const filter = writer.filter(resolveCollision(r.collision, 'Ragdoll'), false)
  writeRagdoll(writer, made.id, filter, rig.words(engines, start))
  writeDrive(made, writer)
  r._scale = scale
  r._session = {
    invalidate: c.invalidate,
    hit(k, point, impulse) {
      const index = engines[k] & BODY_INDEX
      writer.impulseAt(index, [impulse.x, impulse.y, impulse.z], [point.x, point.y, point.z])
      c.invalidate()
    },
  }
  showParts(made)
  return made
}

/** Lets go of `made`: its slots freed, its id given back, its bones the animation's again. */
export function dropMade({ bodies }: RagdollParts, ids: Ids, made: Made) {
  for (const engine of made.engines) bodies.release(engine & BODY_INDEX)
  ids.release(made.id)
  // A model destroyed has no bone to give back.
  if (made.ragdoll.model._alive) {
    made.pose.read()
    made.pose.restore()
  }
  const { ragdoll } = made
  ragdoll._session = null
  ragdoll._demoted = false
  ragdoll._told(0)
}
