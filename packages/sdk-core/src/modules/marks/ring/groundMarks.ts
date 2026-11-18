import { NO_INDEX } from '../../../../../math/src/constants.ts'
import type { Material } from '../../../world/material/material.ts'
import type { Object3D } from '../../../world/object/object3d.ts'
import { DEFAULT_MATTER, physicsMatterOf } from '../../../physics/body/engine.ts'
import { bodyOfNode } from '../../../physics/objectPhysics.ts'
import { TRACK } from './markStore.ts'

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`). */
export type BodyNamer = { meshOf(id: number): Object3D | null } | null

/**
 * What the ground a wheel touches keeps of a tyre, written into its track at `at` (`TRACK`): the
 * body of engine id `body` (`NO_INDEX`: none) named by `host`, at terrain rank `rank` (−1 for a
 * body that is no terrain's). A terrain's quad is of its height field's material at the rank
 * (`PhysicsHeightField.materials`), another body of its material's matter (`physicsMatterOf`): the
 * shares of rubber and print each holds, the default matter's — a hard ground — where it says
 * none. A body that is not static moves: a strip laid on it would not follow it. Read once a body
 * and rank, where they change: what it allocates, it allocates then.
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
  const physics = mesh && bodyOfNode(mesh)
  let rubber = DEFAULT_MATTER.rubber,
    print = DEFAULT_MATTER.print
  const shape = physics?.shape
  if (shape?.type === 'heightField') {
    const own = rank >= 0 ? shape.materials?.[rank] : undefined
    rubber = own?.rubber ?? rubber
    print = own?.print ?? print
  } else if (mesh) {
    const worn = (mesh as { readonly material?: Material | Material[] }).material
    if (worn) ({ rubber, print } = physicsMatterOf(worn))
  }
  state[at + TRACK.groundRubber] = rubber
  state[at + TRACK.groundPrint] = print
  state[at + TRACK.moving] = physics && physics.type !== 'static' ? 1 : 0
}
