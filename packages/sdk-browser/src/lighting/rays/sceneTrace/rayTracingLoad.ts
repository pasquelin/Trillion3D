import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import {
  assertRayTracingSection,
  parseRayTracing,
  type RayTracing,
} from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { ByteMeter } from '../../../geometry/cluster/byteMeter.ts'
import { announcedSidecar, sidecarReader } from '../../../geometry/cluster/sidecarFile.ts'

/** Reads the cache's acceleration structures, once. */
export type RayTracingReader = () => Promise<RayTracing>

/**
 * THE ACCELERATION STRUCTURES OF A CACHE (`rayTracing.bin`, the manifest's `rayTracing` section):
 * the primitives' and the world's HLOD actors', the file parsed (`parseRayTracing`) of the version its section names, when an image's
 * rays want them (`askRayTracing`): the largest file of a cache, which a scene whose rays all march the distance field never reads. A
 * cache whose primitives and actors built none has neither the section nor the file: no reader. A manifest that says of them what
 * cannot be read is refused at the open.
 */
export function rayTracingReader(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): RayTracingReader | undefined {
  announcedSidecar(metadata, 'rayTracing', assertRayTracingSection)
  return sidecarReader(
    metadata,
    'rayTracing',
    assertRayTracingSection,
    (bytes, section) => parseRayTracing(bytes, section.version),
    base,
    signal,
    meter,
  )
}
