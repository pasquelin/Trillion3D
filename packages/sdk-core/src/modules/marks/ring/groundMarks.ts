import { NO_INDEX } from '../../../../../math/src/constants.ts'
import type { Material } from '../../../world/material/material.ts'
import type { Object3D } from '../../../world/object/object3d.ts'
import { bodyOfNode, DEFAULT_MATTER, physicsMatterOf } from '../../../physics/body/engine.ts'
import { TRACK } from './markStore.ts'

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`) and says
 *  whether it moves (`Vehicle._host.moves`). */
export type BodyNamer = { meshOf(id: number): Object3D | null; moves(id: number): boolean } | null

/**
 * What the ground a wheel touches keeps of a tyre, written into its track at `at` (`TRACK`): the
 * body of engine id `body` (`NO_INDEX`: none) named by `host`, at terrain rank `rank` (−1 for a
 * body that is no terrain's). The body is of its matter as the physics reads it — its material's
 * (`physicsMatterOf`), the default's — a hard ground — for one that wears none, a group's body —;
 * a height field's quad of its material at the rank (`PhysicsHeightField.materials`), each share it
 * leaves out the body's, as its friction and its restitution are. A body that moves — dynamic or
 * kinematic, as the physics made it, a cooked one no mesh names too (`host.moves`) — takes no
 * strip: one laid on it would not follow it. Read once a body and rank, where they change: what it
 * allocates, it allocates then.
 */
export function readGround(
  host: BodyNamer,
  body: number,
  rank: number,
  state: Float64Array,
  at: number,
) {
  state[at + TRACK.body] = body
  state[at + TRACK.rank] = rank
  const mesh = body === NO_INDEX ? null : (host?.meshOf(body) ?? null)
  // Its material as the physics reads it (`physics/bodies/bodies.ts`): a group's body wears none.
  const worn = mesh && (mesh as { readonly material?: Material | Material[] }).material
  let { rubber, print } = worn ? physicsMatterOf(worn) : DEFAULT_MATTER
  const physics = mesh ? bodyOfNode(mesh) : undefined
  const shape = physics?.shape
  if (shape?.type === 'heightField' && rank >= 0) {
    const own = shape.materials?.[rank]
    rubber = own?.rubber ?? rubber
    print = own?.print ?? print
  }
  state[at + TRACK.groundRubber] = rubber
  state[at + TRACK.groundPrint] = print
  state[at + TRACK.moving] = body !== NO_INDEX && host?.moves(body) ? 1 : 0
}
