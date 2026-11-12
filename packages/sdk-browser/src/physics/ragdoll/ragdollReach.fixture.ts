/**
 * A ragdoll's reach on the page, no module (`ragdollReach.ts`): the humanoid placed — made unless
 * asked not to be —, a crate a hand grabs or holds, and the targets a frame writes.
 */
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollMode } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { ofOp, taken, type Written } from './ragdollWords.fixture.ts'

type Page = ReturnType<typeof ragdollPage>

/** The targets a frame of `page` writes: `kind, hands, body` and `x, y, z, strength, pull`. */
export function targets(page: Page) {
  page.frame()
  return ofOp(taken(page.writer), OP.ragdollTarget).map(({ words, floats }: Written) => [
    ...words.subarray(2, 5),
    ...floats.subarray(5, 10),
  ])
}

/** A ragdoll on the page in `mode` (its own, `'animated'`, unless given), made unless `unmade`, its
 *  words so far taken; `targets()` runs a frame and reads the targets it wrote. */
export function placed({ unmade = false, mode }: { unmade?: boolean; mode?: RagdollMode } = {}) {
  const page = ragdollPage()
  const { model, ragdoll, asset } = page.place()
  if (mode) ragdoll.mode = mode
  if (!unmade) page.frame()
  page.writer.take()
  return { page, model, ragdoll, asset, targets: () => targets(page) }
}

/** A dynamic crate of 0.2 m at `x, y, z`, in `page`'s scene when given. */
export function crate(x: number, y: number, z: number, page?: Page) {
  const mesh = new Mesh(box(0.2, 0.2, 0.2), new Material('meshStandard'))
  mesh.position.set(x, y, z)
  mesh.physics = 'dynamic'
  page?.scene.add(mesh)
  return mesh
}
