import { families } from '../session/host/families.ts'
import type { loadClusterManifest as loadManifest } from './manifestLoad.ts'

/**
 * `loadClusterManifest` (`manifestLoad.ts`), whose code is the `manifestLoad` family: fetched when
 * the first manifest is read — a read callers already await — and asked again after a refusal
 * (`onDemand.ts`). The arguments and the result are the module's own.
 */
export async function loadClusterManifest(
  ...args: Parameters<typeof loadManifest>
): Promise<Awaited<ReturnType<typeof loadManifest>>> {
  const read = await families.manifestLoad.load()
  return read.loadClusterManifest(...args)
}
