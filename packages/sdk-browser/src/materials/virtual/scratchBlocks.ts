import { alignUp, workgroupCount } from '../../../../math/src/scalar/integers.ts'
import { blocksAcross, previewLevelSize } from '../../../../sdk-core/src/texture/previewLevels.ts'
import { PREVIEW_BLOCK_BYTES } from '../../../../sdk-core/src/texture/previewFormat.ts'
import { BC6H_GROUP } from '../texture/bc6hWgsl.ts'
import { bc6hEncoder } from '../texture/bc6hEncoder.ts'
import { levelView } from '../texture/mips.ts'
import type { TilePlace } from '../texture/tiles.ts'
import { regionOrigin, tailOrigin, type TileRegion } from './write.ts'

/** The bytes a row of blocks is apart from the next in the buffer: what a copy from a buffer into a
 *  texture reads (`bytesPerRow`, a multiple of 256). */
const rowBytesOf = (width: number) => alignUp(blocksAcross(width) * PREVIEW_BLOCK_BYTES, 256)

/** What a level's blocks are read from: its place in the buffer and its rows' pitch. */
type LevelBlocks = { readonly offset: number; readonly rowBytes: number }

/**
 * THE BC6H BLOCKS OF A WORKING TEXTURE whose pool holds BC6H blocks (`BC6H_POOL`,
 * `../texture/bc6hEncoder.ts`): a page's half floats or floats worn as a colour map in a session
 * whose half-float pool its compiled chains keep in BC6H, as Unreal fills such a pool with a texture
 * of another format (`VirtualTextureAdapter.usf`) — no pool of texels opened beside it, no chain
 * taken off its blocks, nothing refused. The working texture keeps its half floats and its mips
 * (`scratch.ts`); after each reduction every level is encoded into one buffer (`encode`,
 * `bc6hWgsl.ts`), each level's rows of blocks 256 bytes apart, and a tile or a tail goes into the pool
 * by a copy from the buffer (`copyTile`, `copyTail`), whole blocks, at the places a block tile is
 * written (`writeBlocks.ts`). The buffer holds an eighth of the half floats' bytes, its rows padded;
 * nothing is encoded but after a new picture.
 */
export function createScratchBlocks(device: GPUDevice, texture: GPUTexture) {
  const { width, height, mipLevelCount } = texture
  const levels: LevelBlocks[] = []
  let size = 0
  for (let level = 0; level < mipLevelCount; level++) {
    const [w, h] = previewLevelSize(width, height, level)
    const rowBytes = rowBytesOf(w)
    levels.push({ offset: size, rowBytes })
    size += rowBytes * blocksAcross(h)
  }
  const buffer = device.createBuffer({
    label: 'Trillion3D texture BC6H blocks',
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const made = bc6hEncoder(device)
  /** Each level's group: its view, and its rows of blocks in the buffer. */
  const groups = levels.map(({ offset, rowBytes }, level) =>
    device.createBindGroup({
      label: 'Trillion3D texture BC6H blocks',
      layout: made.layout,
      entries: [
        { binding: 0, resource: levelView(texture, level) },
        {
          binding: 1,
          resource: {
            buffer,
            offset,
            size: rowBytes * blocksAcross(previewLevelSize(width, height, level)[1]),
          },
        },
      ],
    }),
  )
  /** A copy of `extent` texels of level `level` from block `(bx, by)` to `origin` of `pool`. */
  const copy = (
    encoder: GPUCommandEncoder,
    pool: GPUTexture,
    origin: GPUOrigin3D,
    level: number,
    [bx, by]: readonly [number, number],
    [w, h]: readonly [number, number],
  ) => {
    const { offset, rowBytes } = levels[level]!
    encoder.copyBufferToTexture(
      { buffer, offset: offset + by * rowBytes + bx * PREVIEW_BLOCK_BYTES, bytesPerRow: rowBytes },
      { texture: pool, origin },
      [alignUp(w, 4), alignUp(h, 4), 1],
    )
  }
  return {
    /** Whether the encoder is compiled: a reduction without it encodes nothing (`TileScratch.ready`). */
    ready: () => !!made.stage.get(),
    /** Every level encoded into the buffer, in `pass`, once its mips are built. */
    encode(pass: GPUComputePassEncoder) {
      const pipeline = made.stage.get()
      if (!pipeline) return
      pass.setPipeline(pipeline)
      groups.forEach((group, level) => {
        const [w, h] = previewLevelSize(width, height, level)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(
          workgroupCount(blocksAcross(w), BC6H_GROUP),
          workgroupCount(blocksAcross(h), BC6H_GROUP),
        )
      })
    },
    /** A tile's region of level `level` into its cell of `pool`, whole blocks. */
    copyTile(
      encoder: GPUCommandEncoder,
      pool: GPUTexture,
      place: TilePlace,
      level: number,
      region: TileRegion,
    ) {
      const from = [region.sx / 4, region.sy / 4] as const
      copy(encoder, pool, regionOrigin(place, region), level, from, [region.width, region.height])
    },
    /** The tail's levels, `tail` to `last`, at their places in its cell of `pool`. */
    copyTail(
      encoder: GPUCommandEncoder,
      pool: GPUTexture,
      place: TilePlace,
      tail: number,
      last: number,
    ) {
      for (let level = tail; level <= last; level++)
        copy(
          encoder,
          pool,
          tailOrigin(place, level - tail),
          level,
          [0, 0],
          previewLevelSize(width, height, level),
        )
    },
    destroy: () => buffer.destroy(),
  }
}

/** What `createScratchBlocks` makes. */
export type ScratchBlocks = ReturnType<typeof createScratchBlocks>
