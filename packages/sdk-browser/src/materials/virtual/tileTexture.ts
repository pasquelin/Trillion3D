import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { TileLayout } from '../texture/tiles.ts'
import type { ChainLayouts, PoolLane, TailBytes } from '../texture/blockFormats.ts'
import type { TextureLevelReader } from '../texture/levelReader.ts'

/**
 * Where a texture's texels come from. `bytes`: everything fits in the sidecar tail, nothing is
 * streamed. `baked`: the tail comes from the sidecar, streamed levels are read cooked from the
 * cache whose scene built the texture, by that cache's reader, in the files its layouts name.
 * `host`: neither, the host image goes through a working texture whose mips the GPU builds —
 * `cooked` when a whole chain stands in the cache for it, its picture live in its stead
 * (`../texture/liveImages.ts`). A tail holds every encoding; the atlas pins its lane's.
 */
type TileSource =
  | { kind: 'bytes'; tail: TailBytes }
  | {
      kind: 'baked'
      sha256: string
      atlas: number
      tail: TailBytes & ChainLayouts
      read: TextureLevelReader
    }
  | { kind: 'host'; map: Texture; cooked?: true }

/** A texture of the atlas: tile geometry, pool lane, texels, and its record — none for the fill. */
export type TileTexture = {
  retired?: boolean
  layout: TileLayout
  lane: PoolLane
  /** What the shader reads of its lane's pool (`PoolEncoding.tapOf`): its header's tap. */
  tap: number
  source: TileSource
  texture?: Texture
  /** Its record's `version` when the entry was drawn (`tileCatalogue`): a picture that moved before
   *  its slot is first followed — given live while a session opens or takes the slot — is followed
   *  by the next copy (`sampling/samplingHeaders.ts`), never pinned as drawn. None for the fill. */
  version?: number
  /** Its tiles that landed in the pool, or whose place was given up, and the places a model's image was copied into where they lie
   *  (`sources/sources.ts`, `refreshHost`): what a view that draws it alone follows (`skyTilesLanded`), and the imprints that wear it
   *  (`texturesLanded`). */
  landed?: number
  /** The slots of its siblings (`page/pageTable.ts`): the maps of a material read at its coordinates and of its size, in the colour
   *  atlas by slot or in the data atlas by slot plus `SIBLING_DATA`. */
  siblings?: readonly number[]
}
