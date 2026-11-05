import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import {
  assertRayTracingSection,
  type RayTracing,
} from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { ByteMeter } from '../../../geometry/cluster/byteMeter.ts'
import { fetchBytes } from '../../../geometry/cluster/pages.ts'
import { announcedSidecar } from '../../../geometry/cluster/sidecarFile.ts'
import { corruptObject } from '../../../geometry/cluster/verified.ts'
import { rayTracingOffThread } from '../../../geometry/work/host.ts'

/** Reads the cache's acceleration structures. */
export type RayTracingReader = () => Promise<RayTracing>

/**
 * THE ACCELERATION STRUCTURES OF A CACHE (`rayTracing.bin`, the manifest's `rayTracing` section):
 * the primitives' and the world's HLOD actors', read when an image's rays want them (`askRayTracing`, which asks once): the largest
 * file of a cache, which a scene whose rays all march the distance field never reads. A cache whose primitives and actors built none
 * has neither the section nor the file: no reader. A manifest that says of them what cannot be read is refused at the open.
 *
 * Its bytes are checked and parsed off the main thread (`rayTracingOffThread`), which an image is drawing by then.
 */
export function rayTracingReader(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): RayTracingReader | undefined {
  const found = announcedSidecar(metadata, 'rayTracing', assertRayTracingSection)
  if (!found) return undefined
  const { section, announced } = found
  const url = new URL(section.file, base).href
  const read = async (): Promise<RayTracing> => {
    const buffer = await fetchBytes(url, signal, meter)
    const bytes = buffer.byteLength
    if (bytes !== announced.bytes) throw corruptObject(url, announced, bytes, undefined)
    const answer = await rayTracingOffThread(buffer, {
      sha256: announced.sha256,
      version: section.version,
    })
    // A worker that vanished with the bytes: read again, the pool broken, on the main thread.
    if (!answer) return read()
    if (!answer.file) throw corruptObject(url, announced, bytes, answer.sha256)
    return answer.file
  }
  return read
}
