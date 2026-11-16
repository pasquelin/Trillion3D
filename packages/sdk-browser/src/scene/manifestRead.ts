import { families } from '../session/host/families.ts'
import type { loadClusterManifest as loadManifest } from './manifestLoad.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'

/**
 * `loadClusterManifest` (`manifestLoad.ts`), whose code is the `manifestLoad` family: fetched when
 * the first manifest is read — a read callers already await — and asked again after a refusal
 * (`onDemand.ts`). The arguments and the result are the module's own. The caller starts the
 * families its content draws with as soon as it is read (`manifestFamilies`), beside the reads
 * that follow.
 */
export async function loadClusterManifest(
  ...args: Parameters<typeof loadManifest>
): Promise<Awaited<ReturnType<typeof loadManifest>>> {
  const read = await families.manifestLoad.load()
  return read.loadClusterManifest(...args)
}

/** The families a manifest's primitives draw with, started where it is read: a primitive that
 *  deforms (`Primitive.deformation`), the deformation's code — none where the reader's models
 *  `deform` not, the deformation module off for the world that reads it. Whoever draws them awaits
 *  them later, as before (`families.ts`): only their download moves ahead, beside the scene's
 *  reads. */
export function manifestFamilies(metadata: Pick<ClusterManifest, 'primitives'>, deform = true) {
  if (deform && metadata.primitives.some((primitive) => primitive.deformation))
    families.deformation.get()
}
