import { rowsSince, type Texture } from '../../../../sdk-core/src/texture/contract.ts'
import {
  holdsFloats,
  texelsGoingUp,
  texelsRefusal,
  textureFloats,
  textureRgba,
  writeRowsUp,
} from '../texture/rawTexels.ts'
import { generateMaterialMips } from '../texture/mipBatch.ts'
import type { MipChain } from '../texture/mipGroups.ts'
import {
  floatMipFormat,
  levelTurnPipeline,
  materialMipPipeline,
  materialMipTexture,
  turnFlags,
} from '../texture/mips.ts'
import { mipLevelCountFor } from '../texture/tiles.ts'
import { textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { videoWithoutFrame } from '../texture/imageExtent.ts'
import type { TilePlace } from '../texture/tiles.ts'
import { createScratchBlocks } from './scratchBlocks.ts'
import { BC6H_POOL, workingFormat } from '../texture/bc6hEncoder.ts'
import { copyTailFromTexture, copyTileFromTexture, type TileRegion } from './write.ts'

/**
 * Working texture of a host texture: the whole source, transferred once, and its mip chain built
 * by the GPU with the materials rule (the mean of the four texels, colours in linear light), one
 * compute pass (`generateMaterialMips`). Tiles are then copied into the pool, level by level: the levels are
 * stored as `materialMipTexture` says — `rgba8unorm`, viewed in the pool's sRGB format for a
 * colour texture —, a format the pool's copies take (they differ in `-srgb` alone). A picture
 * copy into `rgba8unorm` stores the picture's bytes, as into its sRGB twin. Raw texels of half
 * floats or floats fill a chain of the colour atlas's half-float pool, in its own format
 * (`rgba16float`, or `rgba32float` where the pool is), their light past white kept; where that pool
 * holds BC6H blocks, a chain of half floats whose levels are encoded into BC6H blocks after each
 * reduction, which the tiles are copied from (`scratchBlocks.ts`).
 *
 * This is the path of a texture WITHOUT a cooked chain — one a host decoded itself, or a test
 * scene that gives its texels in memory. It costs the whole source every time a tile of that
 * texture is missing, and that is intended: GPU memory held stays that of the pool, and the
 * price is paid in transfer, measured, never in resident bytes. The cache's cooked chain is the
 * reference path; this one exists only so that no scene is refused. A LIVE texture — one whose
 * picture moved since the session opened: a video, a canvas redrawn — keeps its working texture,
 * one of its own size, refilled in place at each new picture (`fill`, #362).
 */
export type TileScratch = {
  texture: GPUTexture
  /** Bytes it holds, mips included (`textureBytesOf`). */
  bytes: number
  /** Writes the source's current picture again, mips included: what a live texture keeps. Its
   *  turn and its mips in `encoder` when given, submitted by its owner at once (`reduce`). */
  fill(encoder?: GPUCommandEncoder): void
  /** Builds its mips again from the picture it holds: in `encoder` when given, which its owner
   *  submits before any other batch writes the mips' uniforms (`generateMaterialMips`), else in a
   *  submit of its own. */
  reduce(encoder?: GPUCommandEncoder): void
  /** Its mips not built since its first picture: `reduce`, or a batch taking its `chain`. */
  readonly stale: boolean
  /** What `reduce` hands `generateMaterialMips`, for a batch that reduces several at once: the
   *  mips are then built, no longer `stale`. */
  chain(): MipChain
  /** Whether the programs its next reduction runs are compiled — the levels', and the turn of
   *  its raw texels where one waits —: a reduction without them builds nothing. Asked where they
   *  are not, compiled off the frame (`prepareHostReductions` asks them ahead for an atlas). */
  ready(): boolean
  /** The command buffer that turned its picture was submitted: a static picture's raw texels
   *  (`turn`) are let go. A live texture never settles: it keeps them for its next picture. */
  settle(): void
  /** Level `level`'s `region` copied into its cell `place` of `pool`, in `encoder`. */
  copyTile(
    encoder: GPUCommandEncoder,
    pool: GPUTexture,
    place: TilePlace,
    level: number,
    region: TileRegion,
  ): void
  /** Levels `tail` to `last` copied into the tail's cell `place` of `pool`, in `encoder`. */
  copyTail(
    encoder: GPUCommandEncoder,
    pool: GPUTexture,
    place: TilePlace,
    tail: number,
    last: number,
  ): void
  destroy(): void
}

/** What a working texture is made of: its host texture, size and pool format, the error code of a
 *  picture it cannot read, and the label its textures are counted by on the device
 *  (`gpuAllocatedByLabel`): the atlases' working textures share one, a holder of its own picture
 *  names its own. */
type ScratchOptions = {
  map: Texture
  width: number
  height: number
  format: GPUTextureFormat
  errorCode: string
  label?: string
}

/** The label of the atlases' working textures. */
const SCRATCH_LABEL = 'Trillion3D texture scratch'

/** The working texture's descriptor: stored as `materialMipTexture` says, its whole chain. */
function scratchDescriptor({
  width,
  height,
  format,
  label = SCRATCH_LABEL,
}: ScratchOptions): GPUTextureDescriptor {
  return {
    label,
    size: { width, height, depthOrArrayLayers: 1 },
    ...materialMipTexture(format),
    mipLevelCount: mipLevelCountFor(width, height),
    // A picture copy writes as a draw does: it asks `RENDER_ATTACHMENT` of its destination.
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.RENDER_ATTACHMENT,
  }
}

/** What a working texture keeps of its raw texels: the texture of their own format `writeTexture`
 *  fills when the host texture asks them turned, or they are half floats bound for a chain of
 *  floats, and the turn its next reduction runs, if one waits. */
type Raw = { texture?: GPUTexture; turn?: { raw: GPUTexture; flags: number } }

/**
 * The raw texels of `map` as they go up into a working texture of format `into`, none for a
 * picture: bytes (`textureRgba`, RGBA8) or half floats and floats (`textureFloats`), each in its own
 * format. Texels the gate refuses are refused by name (`texelsRefusal`), and so are floats bound
 * for a chain of bytes — a data map's: only the colour atlas has a half-float pool.
 */
function rawTexelsOf(map: Texture, into: GPUTextureFormat) {
  const rgba = textureRgba(map),
    floats = !rgba && holdsFloats(map)
  if (!rgba && !floats) return null
  const refusal = texelsRefusal(map)
  if (refusal) throw new Error(refusal)
  if (rgba) return { ...rgba, format: 'rgba8unorm' as const, channels: 4 }
  if (!floatMipFormat(into))
    throw new Error(
      `texel format ${map.format.toUpperCase()} is held by a colour map's half-float pool alone`,
    )
  return textureFloats(map)
}

/** How raw `texels` of `map` go up into `texture` (`texelsGoingUp`), the turn they ask, and whether
 *  they are level 0 as they are — of the chain's own format, asking no turn — or go into the raw
 *  texture, which the next reduction turns into level 0. The one rule the whole picture and its
 *  rows go up by. */
function goingUp(
  map: Texture,
  texture: GPUTexture,
  texels: NonNullable<ReturnType<typeof rawTexelsOf>>,
) {
  const flags = turnFlags(map),
    up = texelsGoingUp(texels, texture.format)
  return { flags, up, direct: !flags && up.format === texture.format }
}

/**
 * Sends the picture as it is now, its mips not built, under the host texture's `flipY` and
 * `premultiplyAlpha`: the picture's last row lands at v = 0 (#362). Raw texels go up as they are,
 * by `writeTexture`: into level 0 when they ask no turn; into `raw` otherwise, which the next
 * reduction turns into level 0 as its first step (`turnLevel`, `../texture/mipsWgsl.ts`) — no
 * texel touched here, no ring, no pass of their own.
 */
function uploadPicture(
  device: GPUDevice,
  texture: GPUTexture,
  { map, width, height, errorCode, label = SCRATCH_LABEL }: ScratchOptions,
  raw: Raw,
) {
  const texels = rawTexelsOf(map, texture.format)
  if (texels) {
    if (texels.width !== width || texels.height !== height) throw new Error('TEXTURE_SOURCE_SIZE')
    const { flags, up, direct } = goingUp(map, texture, texels)
    if (direct) return writeRowsUp(device.queue, texture, texels, up, 0, height - 1)
    raw.texture ??= device.createTexture({
      label: label === SCRATCH_LABEL ? 'Trillion3D texture raw texels' : `${label} raw texels`,
      size: { width, height },
      format: up.format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    writeRowsUp(device.queue, raw.texture, texels, up, 0, height - 1)
    raw.turn = { raw: raw.texture, flags }
  } else {
    const image = map.image as GPUCopyExternalImageSource | undefined
    if (!image) throw new Error(errorCode)
    // A video with no frame yet, or none while it seeks, has nothing to copy, and the device throws:
    // the texture keeps what it holds until the frame's `needsUpdate`.
    if (videoWithoutFrame(image)) return
    device.queue.copyExternalImageToTexture(
      { source: image, flipY: map.flipY },
      { texture, premultipliedAlpha: map.premultiplyAlpha },
      [width, height],
    )
  }
}

const moved: [number, number] = [0, 0]

/**
 * The rows of the picture written in place since `sent` (`rowsSince`, `Texture.writeRows`) sent
 * again alone, as the reference updates a texture's regions (`UpdateTextureRegions`): raw texels,
 * into level 0, or into `raw`, which the next reduction turns. False when they cannot be — another
 * kind of picture, another size, raw texels let go, a write since that moved more than rows.
 */
function uploadRows(
  device: GPUDevice,
  texture: GPUTexture,
  { map, width, height }: ScratchOptions,
  raw: Raw,
  sent: number,
) {
  // Texels the gate refuses throw here, as the whole picture's send would.
  const texels = rawTexelsOf(map, texture.format)
  if (!texels || texels.width !== width || texels.height !== height) return false
  const rows = rowsSince(map, sent, moved)
  if (!rows) return false
  // Rows past the picture's last hold nothing to send.
  const first = rows[0],
    last = Math.min(rows[1], height - 1)
  if (first > last) return true
  const { flags, up, direct } = goingUp(map, texture, texels),
    into = direct ? texture : raw.texture
  if (!into) return false
  writeRowsUp(device.queue, into, texels, up, first, last)
  if (into === raw.texture) raw.turn = { raw: into, flags }
  return true
}

/** Whether the programs of the next reduction of a chain of `format` are compiled: the levels', and
 *  the turn of its raw texels where one waits. Both are asked at once: a turn asked only once the
 *  levels' program landed would wait for a second compile. */
function reductionReady(device: GPUDevice, format: GPUTextureFormat, raw: Raw): boolean {
  const levels = materialMipPipeline(device, format).pipeline
  const turn = !raw.turn || levelTurnPipeline(device, raw.turn.flags, format)
  return !!levels && !!turn
}

export function createTileScratch(device: GPUDevice, options: ScratchOptions): TileScratch {
  const { width, height, map } = options
  const format = workingFormat(options.format)
  const descriptor = scratchDescriptor({ ...options, format })
  const texture = device.createTexture(descriptor)
  const blocks = options.format === BC6H_POOL ? createScratchBlocks(device, texture) : undefined
  /** Its raw texels, made at the first picture that asks a turn and kept while it lives. */
  const raw: Raw = {}
  let stale = true,
    /** The version of the picture it last sent (`Texture.version`). */
    sent = map.version
  const upload = () => {
    if (!uploadRows(device, texture, options, raw, sent))
      uploadPicture(device, texture, options, raw)
    sent = map.version
  }
  /** The next reduction's chain, the turn of the picture it waits for taken with it. */
  const chain = (): MipChain => {
    stale = false
    const { turn } = raw
    raw.turn = undefined
    return { texture, format, width, height, turn, ...(blocks && { blocks: blocks.encode }) }
  }
  const reduce = (encoder?: GPUCommandEncoder) => generateMaterialMips(device, [chain()], encoder)
  /** A static picture turned and submitted: its raw texels are let go. */
  const settle = () => {
    if (raw.turn) return
    raw.texture?.destroy()
    raw.texture = undefined
  }
  const destroy = () => {
    texture.destroy()
    blocks?.destroy()
    raw.texture?.destroy()
    raw.texture = raw.turn = undefined
  }
  try {
    uploadPicture(device, texture, options, raw)
  } catch (error) {
    // A picture refused at its first fill leaves no texture behind: its tile asks again.
    destroy()
    throw error
  }
  return {
    texture,
    bytes: textureBytesOf(descriptor) ?? 0,
    fill: (encoder?: GPUCommandEncoder) => {
      upload()
      reduce(encoder)
    },
    reduce,
    get stale() {
      return stale
    },
    chain,
    ready: () => reductionReady(device, format, raw) && (!blocks || blocks.ready()),
    settle,
    copyTile: (encoder, pool, place, level, region) =>
      blocks
        ? blocks.copyTile(encoder, pool, place, level, region)
        : copyTileFromTexture(encoder, pool, place, texture, level, region),
    copyTail: (encoder, pool, place, tail, last) =>
      blocks
        ? blocks.copyTail(encoder, pool, place, tail, last)
        : copyTailFromTexture(encoder, pool, place, texture, [width, height], tail, last),
    destroy,
  }
}
