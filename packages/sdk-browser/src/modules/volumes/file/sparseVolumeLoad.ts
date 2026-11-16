import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { ByteMeter } from '../../../geometry/cluster/byteMeter.ts'
import { sidecarReader } from '../../../geometry/cluster/sidecarFile.ts'
import { signalWith } from '../../../../../sdk-core/src/runtime/followSignal.ts'
import { ABANDONED } from '../../../../../sdk-core/src/runtime/abandoned.ts'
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
export type SparseVolumesReader = (() => Promise<SparseVolumes>) & { forget(): void }

/** The volumes of the file `bytes`, as its section names them: each frame parsed at its first ask
 *  and kept. */
function parsedVolumes(bytes: Uint8Array, { volumes }: SparseVolumesSection): SparseVolumes {
  const parsed = new Map<string, SparseVolumeFrame>()
  return {
    volumes,
    volumeOfNode: (node) => volumes.find((volume) => volume.node === node),
    frame(volume, frame) {
      const where = volume.frames[frame]
      const key = `${volume.node}:${frame}`
      let found = parsed.get(key)
      if (!found) {
        found = parseSparseVolumeFrame(bytes.subarray(where.offset, where.offset + where.bytes))
        parsed.set(key, found)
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
  // Each read under a signal of its own, which the session's aborts too: the one `forget` aborts.
  const reading = () => {
    const own = new AbortController()
    const read = sidecarReader(
      metadata,
      'sparseVolumes',
      assertSparseVolumesSection,
      parsedVolumes,
      base,
      signalWith(own.signal, signal),
      meter,
    )
    return read && { read, own }
  }
  const first = reading()
  if (!first) return undefined
  let current = first
  return Object.assign(() => current.read(), {
    forget() {
      // A download under way stops: its rejection lands where its asker, closed, says nothing.
      current.own.abort(ABANDONED)
      // The manifest that announced the file still does: a read let go is made again.
      current = reading()!
    },
  })
}
