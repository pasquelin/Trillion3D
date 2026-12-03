// What the strands' visibility reads back of an image, and the CPU twins of the words the shaders pack
// that every check of the proof reads through (`visibilityChecks.ts`, `visibilityCompaction.ts`).
import {
  HAIR_COORD_BITS,
  HAIR_COORD_MASK,
  HAIR_NODE_OFFSET_BITS,
  HAIR_NODE_OFFSET_MASK,
  HAIR_TILE_LISTS,
  HAIR_TILE_EDGE,
} from '../../../packages/sdk-browser/src/modules/hair/visibility/engine.ts'
import { HEIGHT, SAMPLES, WIDTH } from './visibilityScenes.ts'

/** The rank of the first compacted sample of a pixel, and how many it has, from its descriptor. */
export const unpackNodeDesc = (desc: number) => ({
  offset: desc & HAIR_NODE_OFFSET_MASK,
  count: desc >>> HAIR_NODE_OFFSET_BITS,
})

/** What the proof reads back of an image. */
export interface Readbacks {
  /** Whether the samples are the 64-bit words' pairs (identifier, depth key), else two planes. */
  readonly wide: boolean
  readonly samples: Uint32Array
  readonly transmittance: Float32Array
  readonly tiles: { x: number; y: number; capacity: number }
  readonly tileCounts: Uint32Array
  readonly tileLists: Uint32Array
  readonly drawArgs: Uint32Array
  readonly dispatchArgs: Uint32Array
  readonly descriptors: Uint32Array
  readonly coverage: Float32Array
  readonly placed: number
  readonly nodeVis: Uint32Array
  readonly nodeCoord: Uint32Array
  readonly nodeArgs: Uint32Array
  /** The materials of the compacted samples (`HAIR_NODE_DATA_WORDS` words each). */
  readonly nodeData: Uint32Array
  /** The depth of the nearest strand of each pixel, the opaque depth after the patch, and the surfaces'
   *  flags after it. */
  readonly hairOnlyDepth: Float32Array
  readonly depth: Float32Array
  readonly flags: Uint32Array
  /** What the opaque depth and the flags held before the strands patched them. */
  readonly depthBefore: number
  readonly flagsBefore: number
}

/** The identifier and depth key of sample `index`. */
export const sampleAt = (read: Readbacks, index: number) =>
  read.wide
    ? { id: read.samples[index * 2]!, key: read.samples[index * 2 + 1]! }
    : { id: read.samples[WIDTH * HEIGHT * SAMPLES + index]!, key: read.samples[index]! }

/** Whether the pixel (`x`, `y`) lies in a tile of `listed` (`tileSets`): the pixels whose descriptor and
 *  coverage the compaction writes, which every reader goes through. */
export const inTiles = (listed: Set<string>, x: number, y: number) =>
  listed.has(`${Math.floor(x / HAIR_TILE_EDGE)},${Math.floor(y / HAIR_TILE_EDGE)}`)

/** The tiles of each list, as sets of `x,y`. */
export function tileSets(read: Readbacks) {
  return Array.from({ length: HAIR_TILE_LISTS }, (_, list) => {
    const words = Array.from(
      { length: read.tileCounts[list]! },
      (_, k) => read.tileLists[list * read.tiles.capacity + k]!,
    )
    return new Set(words.map((word) => `${word & HAIR_COORD_MASK},${word >>> HAIR_COORD_BITS}`))
  })
}
