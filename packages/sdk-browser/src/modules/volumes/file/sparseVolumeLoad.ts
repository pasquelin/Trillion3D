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

/** The manifest's section of the volumes. */
const KEY = 'sparseVolumes'

/** A cache a session may read volumes of: its manifest, and the folder its files are read against. */
type VolumesCache = Pick<MeshFile, 'metadata' | 'base'>

/** The volumes files of the caches a session follows, each read the first time it is asked and kept,
 *  a rejection too, until `forget` — the volumes module stopped — or its cache gone lets that read
 *  go, a download still under way aborted: the next ask reads the file again. */
export interface SparseVolumesReader {
  /** The files announced, in the order their caches joined: the same record for a file as long as
   *  it is followed. Reads nothing by itself. */
  files(): readonly FollowedVolumes[]
  /** Whether a cache followed announces a volumes file. */
  announced(): boolean
  /** Bumped each time the files followed change: a read asked before is no longer theirs. */
  revision(): number
  /** Follows `caches`, those the scene draws from now: one that joined the session after it opened
   *  brings its volumes, one that left lets its file go. Reads nothing by itself. */
  follow(caches: readonly VolumesCache[]): void
  /** Lets every read go. */
  forget(): void
}

/** The volumes of one file: each entry of its manifest's section with its frames, read when asked. */
export interface FileVolumes {
  readonly volumes: readonly SparseVolumeEntry[]
  /** Frame `frame` of `volume`, parsed once and kept. */
  frame(volume: SparseVolumeEntry, frame: number): SparseVolumeFrame
}
/** The volumes read of the caches a scene draws from. */
export interface SparseVolumes extends FileVolumes {
  /** The volume the node `node` cites in the cache of the folder `cache`, in the first that cites one
   *  there by default. */
  volumeOfNode(node: number, cache?: string): SparseVolumeEntry | undefined
}

/** A volumes file followed: the folder of its cache, and its read. */
export interface FollowedVolumes {
  readonly cache: string
  readonly read: ForgettingReader<FileVolumes>
}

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

/**
 * THE VOLUMES A SESSION READS (`sparseVolumes.bin`, the manifest's `sparseVolumes` section): the file
 * of the cache it opens on, then of each cache it follows (`follow`), read once beside its manifest
 * (`readSidecar`) at its first ask, which the frame makes only while a density volume its module
 * draws is declared (`../sparseFiles.ts`), and again after `forget`. A cache whose scene cites no volume has
 * neither the section nor the file: nothing is announced, and nothing is read.
 */
export function sparseVolumesReader(
  opened: VolumesCache,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): SparseVolumesReader {
  const files = new Map<string, FollowedVolumes>()
  let list: readonly FollowedVolumes[] = [],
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
    list = [...files.values()]
    revision++
  }
  follow([opened])
  return {
    files: () => list,
    announced: () => list.length > 0,
    revision: () => revision,
    follow,
    forget() {
      for (const { read } of list) read.forget()
    },
  }
}
