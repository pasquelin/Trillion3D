import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import {
  assertHairStrandsSection,
  parseHairStrands,
  type HairStrands,
} from '../../../../sdk-core/src/hair/hairStrandsFile.ts'
import type { ByteMeter } from '../../geometry/cluster/byteMeter.ts'
import {
  forgettingSidecarReader,
  type ForgettingReader,
} from '../../geometry/cluster/sidecarFile.ts'

/** The strands of a cache, read the first time it is called and kept, a rejection too: the read
 *  outlives the strands' setting switched off and on, until `forget` lets it go — the hair module
 *  stopped, the parsed groups being views into the whole file —, a download still under way
 *  aborted: the next call reads and verifies the file again. */
export type HairStrandsReader = ForgettingReader<HairStrands>

/**
 * THE STRANDS OF A CACHE (`hairStrands.bin`, the manifest's `hairStrands` section): the file read once
 * beside the manifest (`readSidecar`) and parsed (`parseHairStrands`), at the first call of the
 * reader, which the frame makes only while the hair module runs and the strands are on
 * (`hairStrands`), and again after `forget`. A cache whose scene carries no curves has neither the
 * section nor the file: no reader, and nothing is read.
 */
export function hairStrandsReader(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): HairStrandsReader | undefined {
  return forgettingSidecarReader(
    metadata,
    'hairStrands',
    assertHairStrandsSection,
    (bytes) => parseHairStrands(bytes),
    base,
    signal,
    meter,
  )
}
