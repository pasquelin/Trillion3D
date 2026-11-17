import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import {
  assertMeshImprintsSection,
  parseMeshImprints,
  type MeshImprints,
} from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import type { ByteMeter } from '../../geometry/cluster/byteMeter.ts'
import { readSidecar } from '../../geometry/cluster/sidecarFile.ts'

/**
 * THE MESHES' IMPRINTS OF A CACHE (`meshImprints.bin`, the manifest's `meshImprints` section): the file read
 * once beside the manifest (`readSidecar`), and parsed (`parseMeshImprints`). A cache whose meshes keep no
 * imprint has neither the section nor the file, and none is read.
 */
export async function readMeshImprints(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): Promise<MeshImprints[] | undefined> {
  const file = await readSidecar(
    metadata,
    'meshImprints',
    assertMeshImprintsSection,
    base,
    signal,
    meter,
  )
  return file && parseMeshImprints(new Uint8Array(file.bytes))
}
