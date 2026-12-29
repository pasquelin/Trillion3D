import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { createSpanAllocator } from '../../../../math/src/sequence/spanAllocator.ts'
import type {
  DistanceFieldMip,
  DistanceFieldMipData,
  MeshField,
} from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createBlockAllocator } from './allocators.ts'
import { BRICK_VOXELS } from './layout.ts'

/**
 * WHICH MIPS OF WHICH MESHES THE BRICK ATLAS HOLDS, and where. The coarsest mip of a mesh is loaded
 * as soon as a placement uses the mesh and stays while one does; the finer ones are asked for by the
 * GPU (`streamingWgsl.ts`: for each mesh the number of mips its nearest placement wants, from how
 * close that placement is to the camera), and loaded or dropped here, a frame later, within the
 * atlas's room and the frame's upload budget (`atlasRequests.ts`). A mip is a run of words in the
 * indirection tables and a list of blocks of the atlas; a mesh's mips are numbered coarsest first —
 * the reversed order — because the programs read them so and a mesh never holds a finer mip
 * without the coarser.
 */

/** The mips read by parts at once. Each is a request of its own, and a scene of thousands of meshes
 *  asks for them in a few images: past some thousands the browser refuses them all
 *  (`ERR_INSUFFICIENT_RESOURCES`). The others stay asked for, and start as these end. */
const MOST_MIPS_READING = 32

/** What the streaming is allowed (the `meshField` settings). */
export interface AtlasBudget {
  /** Bricks along the first two axes of the atlas. */
  readonly sizeXY: number
  /** Bricks along the third axis past which the finer mips are dropped. */
  readonly maxDepth: number
  /** Bricks to an allocation. */
  readonly blockBricks: number
  /** Bytes of bricks uploaded a frame. */
  readonly uploadBytes: number
  /** Whether the mips added in a frame are allocated last first. */
  readonly reverseOrder: boolean
}

/** A mip loaded: where its table is and which blocks hold its bricks. */
export interface MipState {
  readonly dims: readonly [number, number, number]
  readonly tableOffset: number
  readonly bricks: number
  readonly blocks: readonly number[]
}

/** A mesh with a field the scene holds. */
export interface AssetState {
  readonly field: MeshField
  refCount: number
  /** The mips the GPU last asked for. */
  wanted: number
  /** Coarsest first. */
  readonly mips: MipState[]
}

/** A mip asked to be loaded, which the next frame loads. */
export interface ReadRequest {
  readonly asset: number
  readonly reversed: number
  readonly field: MeshField
}

/** One mip of one asset: a record of the asset buffer, or the data of a mip to upload. */
export interface AssetMip {
  readonly asset: number
  readonly reversed: number
}

/** The reversed mip of a mesh: the file holds the finest first. */
export const mipOf = (field: MeshField, reversed: number): DistanceFieldMip =>
  field.mips[field.mips.length - 1 - reversed]

/** The bytes of the bricks of a mip. */
export const brickBytes = (mip: DistanceFieldMip) => mip.brickCount * BRICK_VOXELS

/** The indirection cells of a mip. */
const tableCells = (mip: DistanceFieldMip) =>
  mip.indirectionSize[0] * mip.indirectionSize[1] * mip.indirectionSize[2]

/** How a reference's atlases read their mips by parts (#1573): the bytes `held` from one to the next, so that fields begun again read
 *  nothing twice, and who is told of each read `started`, for its frames to wait for. */
export interface HeldReads {
  readonly held: Map<DistanceFieldMip, DistanceFieldMipData>
  started(read: Promise<unknown>): void
}

/** The tables and bricks of an atlas's mips: read by parts, or held whole by their file; `reads`, a reference's. */
function createMipReads(reads?: HeldReads) {
  // The tables and bricks of the mips read by parts (`DistanceFieldMip.read`), from their reading
  // to their upload: the atlas holds a mip's bytes only that long.
  const data = reads?.held ?? new Map<DistanceFieldMip, DistanceFieldMipData>()
  const reading = new Map<DistanceFieldMip, object>()
  // The reads under way, those of a mip dropped meanwhile among them: they hold the browser's room until they end.
  let underWay = 0
  return {
    /** The first reading that failed, which the next step throws. */
    failure: undefined as unknown,
    /** Whether the table and bricks of `mip` are held: always for a mip of a file read whole. */
    ready: (mip: DistanceFieldMip) => !mip.read || data.has(mip),
    /** Starts reading `mip` if it is neither held nor being read, and fewer than `MOST_MIPS_READING` are. */
    fetch(mip: DistanceFieldMip) {
      if (this.ready(mip) || !mip.read || reading.has(mip)) return
      if (underWay >= MOST_MIPS_READING) return
      underWay++
      const read = {}
      reading.set(mip, read)
      const landed = mip.read().then(
        (bytes) => {
          underWay--
          if (reading.get(mip) !== read) return
          reading.delete(mip)
          data.set(mip, bytes)
        },
        (error: unknown) => {
          underWay--
          if (reading.get(mip) === read) this.failure ??= error
        },
      )
      reads?.started(landed)
    },
    /** The table and bricks of a mip that is `ready`. */
    dataOf: (mip: DistanceFieldMip): DistanceFieldMipData => data.get(mip) ?? mip,
    /** Lets go of the bytes of a mip read by parts, once uploaded; none held for the next atlas. */
    forget: (mip: DistanceFieldMip) => void (reads || data.delete(mip)),
    /** Reads `mip` no more, its bytes let go: its asset is freed. */
    stopReading(mip: DistanceFieldMip) {
      reading.delete(mip)
      data.delete(mip)
    },
  }
}

/** The atlas's state: its assets, the requests in flight, the space taken; its mips' bytes let go once uploaded, but a reference's
 *  (`reads`). */
export function createAtlasState(reads?: HeldReads) {
  const assets: (AssetState | undefined)[] = []
  const free: number[] = []
  const byField = new Map<MeshField, number>()
  return {
    assets,
    byField,
    ...createMipReads(reads),
    spans: createSpanAllocator(true),
    blocks: createBlockAllocator(),
    /** The mips asked for and not loaded yet. */
    requests: [] as ReadRequest[],
    /** The assets made since the last step, which take their coarsest mip, each with whether it was not held at a step: their placements were then composited without it. */
    added: new Map<number, boolean>(),
    /** The assets a placement stopped using since the last step. */
    removed: new Set<number>(),
    /** The asset of `field` — a compiled mesh's or an HLOD cell's actors' —, made at its first placement; one placement more uses it. */
    reference(field: MeshField) {
      let id = byField.get(field)
      if (id === undefined) {
        id = free.pop() ?? assets.length
        assets[id] = { field, refCount: 0, wanted: 1, mips: [] }
        byField.set(field, id)
        this.added.set(id, false)
      }
      assets[id]!.refCount++
      return id
    },
    /** One placement fewer uses the asset; with none it is freed at the next step. */
    release(id: number) {
      const asset = assets[id]
      if (asset && --asset.refCount <= 0) this.removed.add(id)
    },
    /** Frees asset `id` and its room: its id may be given to another field. */
    drop(id: number) {
      const asset = assets[id]!
      asset.mips.forEach((mip) => this.freeMip(mip))
      for (const mip of asset.field.mips) this.stopReading(mip)
      byField.delete(asset.field)
      assets[id] = undefined
      free.push(id)
    },
    /** Gives a mip's room back. */
    freeMip(mip: MipState) {
      this.spans.release(mip.tableOffset, mip.dims[0] * mip.dims[1] * mip.dims[2])
      if (mip.bricks > 0) this.blocks.release(mip.blocks)
    },
    /** Gives a mip its room, as the next one of its asset. */
    allocate({ asset, reversed }: AssetMip, blockBricks: number) {
      const state = assets[asset]!
      const mip = mipOf(state.field, reversed)
      state.mips.push({
        dims: mip.indirectionSize,
        tableOffset: this.spans.allocate(tableCells(mip)),
        bricks: mip.brickCount,
        blocks: this.blocks.allocate(ceilDiv(mip.brickCount, blockBricks)),
      })
    },
  }
}

export type AtlasState = ReturnType<typeof createAtlasState>
