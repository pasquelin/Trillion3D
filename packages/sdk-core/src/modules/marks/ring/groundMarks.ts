import { NO_INDEX } from '../../../../../math/src/constants.ts'
import type { Material } from '../../../world/material/material.ts'
import type { Object3D } from '../../../world/object/object3d.ts'
import { bodyOfNode, matterShareOf } from '../../../physics/body/engine.ts'
import { TRACK } from './markStore.ts'

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`) and says
 *  whether it moves (`Vehicle._host.moves`). */
export type BodyNamer = { meshOf(id: number): Object3D | null; moves(id: number): boolean } | null

/**
 * The ground a wheel touches, written into its track at `at` (`TRACK`): the body of engine id
 * `body` (`NO_INDEX`: none) named by `host`, at terrain rank `rank` (−1 for a body that is no
 * terrain's), and whether it moves. A body that moves — dynamic or kinematic, as the physics made
 * it, a cooked one no mesh names too (`host.moves`) — takes no strip: one laid on it would not
 * follow it. Read once a body and rank, where they change; what the ground keeps of a tyre is read
 * each step (`readGroundShares`).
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
  state[at + TRACK.moving] = body !== NO_INDEX && host?.moves(body) ? 1 : 0
}

/**
 * What the ground of the track at `at` keeps of a tyre (`readGround`'s body and rank, named by
 * `host`), written into it: each share of rubber and print a height field's quad material at the
 * rank gives (`PhysicsHeightField.materials`), else the body's own (`PhysicsBodyOptions.rubber`,
 * `print`), else its material's as the physics reads it (`matterShareOf`: its own field, then its
 * preset's) — the default matter's, a hard ground, for a body that wears none, a group's —, as a
 * friction left out is. Read as they stand at each step, so a page's write of any of them marks
 * from the next; it allocates nothing.
 */
export function readGroundShares(host: BodyNamer, state: Float64Array, at: number) {
  const body = state[at + TRACK.body],
    rank = state[at + TRACK.rank]
  const mesh = body === NO_INDEX ? null : (host?.meshOf(body) ?? null)
  // Its material as the physics reads it (`physics/bodies/bodies.ts`): a group's body wears none.
  const worn = mesh && (mesh as { readonly material?: Material | Material[] }).material
  const physics = mesh ? bodyOfNode(mesh) : null
  const shape = physics?.shape
  const own = shape?.type === 'heightField' && rank >= 0 ? shape.materials?.[rank] : undefined
  state[at + TRACK.groundRubber] = own?.rubber ?? physics?.rubber ?? matterShareOf(worn, 'rubber')
  state[at + TRACK.groundPrint] = own?.print ?? physics?.print ?? matterShareOf(worn, 'print')
}
