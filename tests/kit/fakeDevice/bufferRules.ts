import { textureExtent } from '../../../packages/sdk-browser/src/gpu/core/textureExtent.ts'
import { BUFFER, TEXTURE, isDepthFormat, srgbPair } from './formats.ts'
import type { TextureInfo } from './textureRules.ts'

/**
 * The rules a device validates when a buffer is made, written or copied, and when a copy reads or
 * writes a texture, as the kit's devices check them (`validation.ts`): a mapped buffer copies
 * only (MAP_READ beside COPY_DST alone, MAP_WRITE beside COPY_SRC alone), a buffer mapped at
 * creation is a whole number of words, a copy's source holds COPY_SRC and its destination
 * COPY_DST, offsets and sizes are words, a texture's rows in a buffer are 256-byte aligned, a
 * resolve's queries lie in their set and its bytes in its buffer. A resource the kit did not make
 * (a test's own) is `undefined` here: only its numbers are checked.
 */

export type BufferInfo = { label?: string; size: number; usage: number }

const name = (info: { label?: string } | undefined) => `"${info?.label ?? ''}"`

/** `descriptor` read as the rules read a buffer, refused when the device would refuse it. */
export function checkBuffer(descriptor: GPUBufferDescriptor): BufferInfo {
  const { label, size, usage } = descriptor
  const where = `[Buffer ${name(descriptor)}]`
  if (!usage) throw new Error(`${where}: usage is 0`)
  if (!(Number.isFinite(size) && size >= 0)) throw new Error(`${where}: size ${size}`)
  if (descriptor.mappedAtCreation && size % 4)
    throw new Error(`${where}: mappedAtCreation with a size of ${size}, not a multiple of 4`)
  if (usage & BUFFER.MAP_READ && usage & ~(BUFFER.MAP_READ | BUFFER.COPY_DST))
    throw new Error(`${where}: usage ${usage} has MapRead beside more than CopyDst`)
  if (usage & BUFFER.MAP_WRITE && usage & ~(BUFFER.MAP_WRITE | BUFFER.COPY_SRC))
    throw new Error(`${where}: usage ${usage} has MapWrite beside more than CopySrc`)
  return { label, size, usage }
}

/** `buffer`'s usage holds `flag`, by the name the device gives it. */
function needs(where: string, info: { usage: number } | undefined, flag: number, word: string) {
  if (info && !(info.usage & flag)) throw new Error(`${where}: usage ${info.usage} lacks ${word}`)
}

/** Each of `numbers` a whole number of 4-byte words. */
function words(where: string, numbers: Record<string, number>) {
  for (const [key, value] of Object.entries(numbers))
    if (value % 4) throw new Error(`${where}: ${key} ${value} is not a multiple of 4`)
}

/** `[offset, offset + size)` within `info`. */
function within(where: string, info: BufferInfo | undefined, offset: number, size: number) {
  if (info && offset + size > info.size)
    throw new Error(`${where}: ${offset}+${size} past the buffer's ${info.size} bytes`)
}

export function checkCopyBuffers(
  from: BufferInfo | undefined,
  fromOffset: number,
  to: BufferInfo | undefined,
  toOffset: number,
  size: number,
) {
  const where = `[CopyBufferToBuffer ${name(from)} -> ${name(to)}]`
  needs(where, from, BUFFER.COPY_SRC, 'CopySrc')
  needs(where, to, BUFFER.COPY_DST, 'CopyDst')
  words(where, { 'source offset': fromOffset, 'destination offset': toOffset, size })
  within(where, from, fromOffset, size)
  within(where, to, toOffset, size)
  if (from && from === to) throw new Error(`${where}: a buffer copied onto itself`)
}

/** What the device checks of a call `call` that writes `[offset, offset + size)` of `info`. */
function checkWritten(call: string, info: BufferInfo | undefined, offset: number, size: number) {
  const where = `[${call} ${name(info)}]`
  needs(where, info, BUFFER.COPY_DST, 'CopyDst')
  words(where, { offset, size })
  within(where, info, offset, size)
}

export function checkClear(info: BufferInfo | undefined, offset: number, size?: number) {
  checkWritten('ClearBuffer', info, offset, size ?? (info ? info.size - offset : 0))
}

export function checkWriteBuffer(info: BufferInfo | undefined, offset: number, bytes: number) {
  checkWritten('WriteBuffer', info, offset, bytes)
}

/** A texture written by the queue (`writeTexture`), or by an image (`copyExternalImageToTexture`,
 *  which renders into it too). */
export function checkTextureWrite(texture: TextureInfo | undefined, external = false) {
  const where = `[${external ? 'CopyExternalImageToTexture' : 'WriteTexture'} ${name(texture)}]`
  needs(where, texture, TEXTURE.COPY_DST, 'CopyDst')
  if (external) needs(where, texture, TEXTURE.RENDER_ATTACHMENT, 'RenderAttachment')
}

/** The rows a copy moves between a buffer and a texture, by the size it copies. */
const rowsOf = (size: GPUExtent3D | undefined) => {
  if (!size || typeof size !== 'object') return { height: 1, layers: 1 }
  const [, height, layers] = textureExtent(size)
  return { height, layers }
}

/** A copy between a texture and a buffer: `toBuffer` reads the texture into the buffer. */
export function checkTextureBufferCopy(
  texture: TextureInfo | undefined,
  buffer: BufferInfo | undefined,
  layout: GPUTexelCopyBufferLayout,
  size: GPUExtent3D,
  toBuffer: boolean,
) {
  const kind = toBuffer ? 'CopyTextureToBuffer' : 'CopyBufferToTexture'
  const where = `[${kind} ${name(toBuffer ? texture : buffer)} -> ${name(toBuffer ? buffer : texture)}]`
  needs(
    where,
    texture,
    toBuffer ? TEXTURE.COPY_SRC : TEXTURE.COPY_DST,
    toBuffer ? 'CopySrc' : 'CopyDst',
  )
  needs(
    where,
    buffer,
    toBuffer ? BUFFER.COPY_DST : BUFFER.COPY_SRC,
    toBuffer ? 'CopyDst' : 'CopySrc',
  )
  const { height, layers } = rowsOf(size)
  const perRow = layout.bytesPerRow
  if (perRow === undefined && (height > 1 || layers > 1))
    throw new Error(`${where}: bytesPerRow missing for ${height} rows × ${layers} layers`)
  if (perRow !== undefined && perRow % 256)
    throw new Error(`${where}: bytesPerRow ${perRow} is not a multiple of 256`)
}

/** A copy of `size` between two textures. Of a depth or stencil texture, or a multisampled one, it covers the whole
 *  mip of both: the device refuses a part. */
export function checkCopyTextures(
  source: GPUTexelCopyTextureInfo,
  target: GPUTexelCopyTextureInfo,
  size: GPUExtent3D,
  from: TextureInfo | undefined,
  to: TextureInfo | undefined,
) {
  const where = `[CopyTextureToTexture ${name(from)} -> ${name(to)}]`
  needs(where, from, TEXTURE.COPY_SRC, 'CopySrc')
  needs(where, to, TEXTURE.COPY_DST, 'CopyDst')
  if (from && to && !srgbPair(from.format, to.format))
    throw new Error(`${where}: ${from.format} and ${to.format} do not copy into one another`)
  const [width, height] = textureExtent(size)
  for (const [at, info] of [
    [source, from],
    [target, to],
  ] as const) {
    if (!info || (!isDepthFormat(info.format) && info.sampleCount === 1)) continue
    const mip = at.mipLevel ?? 0,
      whole = [Math.max(1, info.width >> mip), Math.max(1, info.height >> mip)]
    if (width !== whole[0] || height !== whole[1])
      throw new Error(
        `${where}: ${width}×${height} does not cover the entire subresource ${whole.join('×')} of ${name(info)} in ${info.format}`,
      )
  }
}

/** `count` queries of a query set from `first` resolved into a buffer: its first query and its range
 *  within the set's `count` — every set carries it, the kit's as a device's —, QUERY_RESOLVE in the
 *  buffer's usage, at an offset that is a multiple of 256 bytes (0 among them), the 8 bytes of each
 *  query within the buffer. */
export function checkResolve(
  querySet: { count?: number } | undefined,
  first: number,
  count: number,
  info: BufferInfo | undefined,
  offset: number,
) {
  const where = `[ResolveQuerySet into ${name(info)}]`
  const queries = querySet?.count
  if (queries !== undefined && first >= queries)
    throw new Error(`${where}: first query ${first} exceeds the ${queries} queries of its set`)
  if (queries !== undefined && count > queries - first)
    throw new Error(
      `${where}: the query range (first ${first}, count ${count}) exceeds the ${queries} queries of its set`,
    )
  needs(where, info, BUFFER.QUERY_RESOLVE, 'QueryResolve')
  if (offset % 256) throw new Error(`${where}: offset ${offset} is not a multiple of 256`)
  within(where, info, offset, 8 * count)
}
