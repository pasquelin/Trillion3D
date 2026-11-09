import { families } from '../session/host/families.ts'
import type { loadClusterManifest as loadManifest } from './manifestLoad.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'

/**
 * `loadClusterManifest` (`manifestLoad.ts`), whose code is the `manifestLoad` family: fetched when
 * the first manifest is read — a read callers already await — and asked again after a refusal
 * (`onDemand.ts`). The arguments and the result are the module's own. The families its content
 * draws with are started as soon as it is read (`manifestFamilies`), beside the reads that follow.
 */
export async function loadClusterManifest(
  ...args: Parameters<typeof loadManifest>
): Promise<Awaited<ReturnType<typeof loadManifest>>> {
  const read = await families.manifestLoad.load()
  const loaded = await read.loadClusterManifest(...args)
  manifestFamilies(loaded.metadata)
  return loaded
}

/** The families a manifest's primitives draw with, started where it is read: a primitive that
 *  deforms (`Primitive.deformation`), the deformation's code. Whoever draws them awaits them
 *  later, as before (`families.ts`): only their download moves ahead, beside the scene's reads. */
function manifestFamilies(metadata: Pick<ClusterManifest, 'primitives'>) {
  if (metadata.primitives.some((primitive) => primitive.deformation)) families.deformation.get()
}
