import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { ByteMeter } from '../../../geometry/cluster/byteMeter.ts'
import {
  forgettingSidecarReader,
  type ForgettingReader,
} from '../../../geometry/cluster/sidecarFile.ts'
import {
  assertSparseVolumesSection,
  parseSparseVolumeFrame,
  type SparseVolumeEntry,
  type SparseVolumeFrame,
  type SparseVolumesSection,
} from './sparseVolumeFile.ts'

/** The volumes of a cache: each entry of the manifest's section with its frames, read when asked. */
export interface SparseVolumes {
  readonly volumes: readonly SparseVolumeEntry[]
  /** The volume the node `node` of the scene cites. */
  volumeOfNode(node: number): SparseVolumeEntry | undefined
  /** Frame `frame` of `volume`, parsed once and kept. */
  frame(volume: SparseVolumeEntry, frame: number): SparseVolumeFrame
}

/** The volumes of a cache, read the first time it is called and kept, a rejection too, until
 *  `forget` lets that read go — the volumes module stopped —, a download still under way aborted:
 *  the next call reads the file again, the one read then under way. */
export type SparseVolumesReader = ForgettingReader<SparseVolumes>

/** The volumes of the file `bytes`, as its section names them: each frame parsed at its first ask
 *  and kept, by its volume and its rank — a frame and a volume asked again found making nothing. */
function parsedVolumes(bytes: Uint8Array, { volumes }: SparseVolumesSection): SparseVolumes {
  const parsed = new Map<SparseVolumeEntry, SparseVolumeFrame[]>()
  return {
    volumes,
    volumeOfNode(node) {
      for (let at = 0; at < volumes.length; at++) if (volumes[at].node === node) return volumes[at]
      return undefined
    },
    frame(volume, frame) {
      let frames = parsed.get(volume)
      if (!frames) parsed.set(volume, (frames = []))
      let found = frames[frame]
      if (!found) {
        const where = volume.frames[frame]
        found = parseSparseVolumeFrame(bytes.subarray(where.offset, where.offset + where.bytes))
        frames[frame] = found
      }
      return found
    },
  }
}

/**
 * THE VOLUMES OF A CACHE (`sparseVolumes.bin`, the manifest's `sparseVolumes` section): the file read
 * once beside the manifest (`readSidecar`) at the first call of the reader, which the frame makes
 * only while a heterogeneous volume its module draws is declared, and again after `forget`. A cache
 * whose scene cites no volume has neither the section nor the file: no reader, and nothing is read.
 */
export function sparseVolumesReader(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): SparseVolumesReader | undefined {
  return forgettingSidecarReader(
    metadata,
    'sparseVolumes',
    assertSparseVolumesSection,
    parsedVolumes,
    base,
    signal,
    meter,
  )
}
