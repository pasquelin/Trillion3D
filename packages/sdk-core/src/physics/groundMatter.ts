import { NO_INDEX } from '../../../math/src/constants.ts'
import { firstMaterial } from '../contracts/material.ts'
import type { Material } from '../world/material/material.ts'
import type { Object3D } from '../world/object/object3d.ts'
import { bodyOfNode } from './objectPhysics.ts'
import { presetMatterOf } from './options.ts'

/** The words of a wheel's ground, as `readGroundMatter` reads them: the engine id of the body it
 *  touches (`NO_INDEX`: none) and the rank of the terrain material under it (−1 for none, a body
 *  that is no height field's), which its reader writes from the step's tyre words; then the shares
 *  of a tyre's rubber and print the ground keeps, which `readGroundMatter` writes. */
export const GROUND = { body: 0, rank: 1, rubber: 2, print: 3 } as const
/** Words of a wheel's ground (`GROUND`). */
export const GROUND_WORDS = 4

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`). */
export type GroundNamer = { meshOf(id: number): Object3D | null } | null

/** The mesh of engine id `body` as `host` names it, `null` for none (`NO_INDEX`) or for a body no
 *  mesh holds: read where a wheel's body changes, never each step — an id past the small integers
 *  (a slot's generation from 64 on, 31-bit small integers) is boxed as it goes into the call. */
export const groundMesh = (host: GroundNamer, body: number): Object3D | null =>
  body === NO_INDEX ? null : (host?.meshOf(body) ?? null)

/**
 * What the ground of a wheel keeps of its tyre, written into its words at `at` (`GROUND`) from its
 * rank there and `mesh`, the body it touches (`groundMesh`, named where the body changes): each
 * share of rubber and print a height field's quad material at the rank gives
 * (`PhysicsHeightField.materials`), else the body's own (`PhysicsBodyOptions.rubber`, `print`), else
 * its material's as the physics reads it (`physicsMatterOf`: its own field, then its preset's,
 * `presetMatterOf`) — the default matter's, a hard ground, for a body that wears none, a group's —,
 * as a friction left out is. Read as they stand, so a page's write of any of them is read from the
 * next step: the tyre marks' rubber and print, the vehicle sounds' squeal and crunch. It allocates
 * nothing: no number goes into a call — the mesh is handed in, the rank read from the words — and
 * each share is written straight from where it is said, the preset's first, each one over it after
 * — a number taken through a `??`, or read by a key the call names, is boxed where it is no small
 * integer, a new number object at each read.
 */
export function readGroundMatter(mesh: Object3D | null, words: Float64Array, at: number) {
  const rank = words[at + GROUND.rank],
    rubber = at + GROUND.rubber,
    print = at + GROUND.print
  // Its material as the physics reads it (`physics/bodies/bodies.ts`): a group's body wears none.
  const worn = mesh && (mesh as { readonly material?: Material | Material[] }).material
  const m = worn ? firstMaterial(worn) : undefined
  const preset = presetMatterOf(m)
  words[rubber] = preset.rubber
  words[print] = preset.print
  if (m?.rubber !== undefined) words[rubber] = m.rubber
  if (m?.print !== undefined) words[print] = m.print
  const physics = mesh ? bodyOfNode(mesh) : null
  if (physics?.rubber !== undefined) words[rubber] = physics.rubber
  if (physics?.print !== undefined) words[print] = physics.print
  const shape = physics?.shape
  const own = shape?.type === 'heightField' && rank >= 0 ? shape.materials?.[rank] : undefined
  if (own?.rubber !== undefined) words[rubber] = own.rubber
  if (own?.print !== undefined) words[print] = own.print
}
