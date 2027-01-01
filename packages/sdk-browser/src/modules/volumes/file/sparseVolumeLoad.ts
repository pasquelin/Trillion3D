import type { MeshFile } from '../../../lighting/meshFiles.ts'
import type { ByteMeter } from '../../../geometry/cluster/byteMeter.ts'
import {
  forgettingSidecarReader,
  sidecarSection,
  type ForgettingReader,
} from '../../../geometry/cluster/sidecarFile.ts'
import {
  assertSparseVolumesSection,
  parseSparseVolumeFrame,
  type SparseVolumeEntry,
  type SparseVolumeFrame,
  type SparseVolumesSection,
} from './sparseVolumeFile.ts'

/** The volumes of a cache, or of each cache a session follows: each entry of the manifest's section
 *  with its frames, read when asked. */
export interface SparseVolumes {
  readonly volumes: readonly SparseVolumeEntry[]
  /** The volume the node `node` cites in the cache of the folder `cache`, in the first that cites one
   *  there by default. */
  volumeOfNode(node: number, cache?: string): SparseVolumeEntry | undefined
  /** Frame `frame` of `volume`, parsed once and kept. */
  frame(volume: SparseVolumeEntry, frame: number): SparseVolumeFrame
}

/** The manifest's section of the volumes. */
const KEY = 'sparseVolumes'

/** A cache a session may read volumes of: its manifest, and the folder its files are read against. */
type VolumesCache = Pick<MeshFile, 'metadata' | 'base'>

/** The volumes of the caches a session follows, read the first time it is called and kept, a
 *  rejection too, until `forget` lets that read go — the volumes module stopped —, a download still
 *  under way aborted: the next call reads the files again, the one read then under way. */
export type SparseVolumesReader = ForgettingReader<SparseVolumes> & {
  /** Whether a cache followed announces a volumes file. */
  announced(): boolean
  /** Bumped each time the files followed change: a read asked before is no longer theirs. */
  revision(): number
  /** Follows `caches`, those the scene draws from now: one that joined the session after it opened
   *  brings its volumes, one that left lets its file go. Reads nothing by itself. */
  follow(caches: readonly VolumesCache[]): void
}

/** The volumes of one file: its entries, and their frames. */
type FileVolumes = Pick<SparseVolumes, 'volumes' | 'frame'>

/** The volumes of the file `bytes`, as its section names them: each frame parsed at its first ask
 *  and kept, by its volume and its rank — a frame and a volume asked again found making nothing. */
function parsedVolumes(bytes: Uint8Array, { volumes }: SparseVolumesSection): FileVolumes {
  const parsed = new Map<SparseVolumeEntry, SparseVolumeFrame[]>()
  return {
    volumes,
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

/** A volumes file followed: the folder of its cache, and its reader. */
type Followed = { readonly cache: string; readonly read: ForgettingReader<FileVolumes> }

/** The volumes of the files `followed`, in their order, each frame read from its own. */
async function joinedVolumes(followed: readonly Followed[]): Promise<SparseVolumes> {
  const files = await Promise.all(followed.map(({ read }) => read()))
  const volumes = files.flatMap((file) => file.volumes),
    rankOf = files.flatMap((file, rank) => file.volumes.map(() => rank))
  return {
    volumes,
    volumeOfNode(node, cache) {
      for (let at = 0; at < volumes.length; at++)
        if (
          volumes[at].node === node &&
          (cache === undefined || followed[rankOf[at]].cache === cache)
        )
          return volumes[at]
      return undefined
    },
    frame: (volume, frame) => files[rankOf[volumes.indexOf(volume)]].frame(volume, frame),
  }
}

/**
 * THE VOLUMES A SESSION READS (`sparseVolumes.bin`, the manifest's `sparseVolumes` section): the file
 * of the cache it opens on, then of each cache it follows (`follow`), read once beside its manifest
 * (`readSidecar`) at the first call of the reader, which the frame makes only while a density volume
 * its module draws is declared, and again after `forget`. A cache whose scene cites no volume has
 * neither the section nor the file: nothing is announced, and nothing is read.
 */
export function sparseVolumesReader(
  opened: VolumesCache,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): SparseVolumesReader {
  const files = new Map<string, Followed>()
  let read: Promise<SparseVolumes> | undefined,
    revision = 0
  function follow(caches: readonly VolumesCache[]) {
    const named = new Set<string>()
    let changed = false
    for (const { metadata, base } of caches) {
      const section = sidecarSection(metadata, KEY) as { file: string } | undefined
      if (!section) continue
      const url = new URL(section.file, base).href
      named.add(url)
      if (files.has(url)) continue
      const check = assertSparseVolumesSection
      const read = forgettingSidecarReader(
        metadata,
        KEY,
        check,
        parsedVolumes,
        base,
        signal,
        meter,
      )!
      files.set(url, { cache: base, read })
      changed = true
    }
    for (const [url, file] of files)
      if (!named.has(url)) {
        file.read.forget()
        changed = files.delete(url)
      }
    if (!changed) return
    read = undefined
    revision++
  }
  follow([opened])
  const reader = () => (read ??= joinedVolumes([...files.values()]))
  return Object.assign(reader, {
    forget() {
      read = undefined
      for (const file of files.values()) file.read.forget()
    },
    announced: () => files.size > 0,
    revision: () => revision,
    follow,
  })
}
