import { textureBytesOf } from './textureBytes.ts'
import { arrayView, eachLayerView, levelView } from './textureViews.ts'

/** What a buffer is for: written by the kernels and the host (`storage`), the uniform, the indirect arguments the kernels
 *  write (a debug table reads their counts back), a list the kernels fill and dispatches are made over, the head that empties it,
 *  and the counters the kernels write and a debug table reads back (`counter`). */
export type BufferKind = 'storage' | 'uniform' | 'args' | 'list' | 'head' | 'counter'

/** What a texture is made as, beside its size and format: its usage (sampled and storage by default) and its dimension (2D). */
export interface TextureOptions {
  usage?: GPUTextureUsageFlags
  dimension?: '2d' | '3d'
  /** The samples a texel holds (a multisampled attachment); 1 by default. */
  sampleCount?: 1 | 4
}

/**
 * WHERE THE RESOURCES OF A VIEW COME FROM, the one way a view names what it holds: GPU objects (`gpuAllocator`), or none,
 * counting what they would hold (`countingAllocator`). A view written once over an allocator asks its bytes of the counting
 * one and makes its resources with the other, so that the bytes it asks the device's budget for (`ledgerAdmitted`) are the
 * allocations themselves and cannot drift from them.
 *
 * THE RESTRICTION: the counting allocator makes nothing, so what it hands back is no resource (the views and buffers it returns
 * are placeholders). A builder written over an allocator only names the resources — keeps them in its result, passes them on —
 * and never touches one (no `createView`, no size read, no bind group made over it): its bytes are counted first, over the
 * placeholders. Whatever needs the resources made is done after the allocator returned, over its result.
 */
export interface ResourceAllocator {
  texture(
    label: string,
    size: readonly number[],
    format: GPUTextureFormat,
    options?: TextureOptions,
  ): GPUTextureView
  /** A texture of `levels` mip levels: a view of all of them, and a view of each alone (to be written, or read by the next level). */
  mipped(
    label: string,
    size: readonly number[],
    format: GPUTextureFormat,
    levels: number,
  ): { all: GPUTextureView; levels: GPUTextureView[] }
  /** A texture of `layers` layers: a view of all of them (an array view) to read together, and a 2D view of each layer alone, to be written or read as a texture of its own. */
  layered(
    label: string,
    size: readonly [number, number],
    format: GPUTextureFormat,
    layers: number,
  ): { all: GPUTextureView; layers: GPUTextureView[] }
  /** A buffer of `words` 32-bit words for `kind`, with the usage `also` adds to the kind's (a proof reads it back with
   *  `COPY_SRC`). */
  buffer(label: string, words: number, kind: BufferKind, also?: GPUBufferUsageFlags): GPUBuffer
  /** A texture of its own, as `texture` makes it, for a user that needs the texture itself (a copy, a view of a
   *  layer), not only a view of it. */
  image(
    label: string,
    size: readonly number[],
    format: GPUTextureFormat,
    options?: TextureOptions,
  ): GPUTexture
}

/** The usage of a buffer of `kind`. */
const usageOf = (kind: BufferKind) => {
  const { STORAGE, UNIFORM, INDIRECT, COPY_DST, COPY_SRC } = GPUBufferUsage
  if (kind === 'uniform') return UNIFORM | COPY_DST
  if (kind === 'args') return STORAGE | INDIRECT | COPY_SRC
  if (kind === 'counter') return STORAGE | COPY_DST | COPY_SRC
  if (kind === 'list') return STORAGE | INDIRECT | COPY_DST
  if (kind === 'head') return COPY_SRC | COPY_DST
  return STORAGE | COPY_DST
}

/** The descriptor of a texture asked of an allocator: its dimension, a size of three counts a volume, its mip levels. */
const descriptorOf = (
  size: readonly number[],
  format: GPUTextureFormat,
  { dimension = '2d', sampleCount = 1 }: TextureOptions,
  mipLevelCount = 1,
) => ({ size: [...size], format, dimension, mipLevelCount, sampleCount })

/** The bytes of a buffer of `words` 32-bit words: never under a vector's. */
const bufferBytes = (words: number) => Math.max(16, words * 4)

/** A view of all the levels of `texture`, and a view of each alone. */
const mipViews = (texture: GPUTexture, levels: number) => ({
  all: texture.createView(),
  levels: Array.from({ length: levels }, (_, level) => levelView(texture, level)),
})

/** A view of all the layers of `texture`, and a 2D view of each alone. */
const layerViews = (texture: GPUTexture, layers: number) => ({
  all: arrayView(texture),
  layers: eachLayerView(texture, layers),
})

/** The allocator over `device`: textures (sampled and storage unless told otherwise) and buffers as asked, named with `label`
 *  first, all counted and kept to be destroyed together. */
export function gpuAllocator(device: GPUDevice, label: string) {
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
  const made: { destroy(): void }[] = []
  let bytes = 0
  const make = (
    name: string,
    size: readonly number[],
    format: GPUTextureFormat,
    options: TextureOptions,
    levels = 1,
  ) => {
    const descriptor = descriptorOf(size, format, options, levels)
    const created = device.createTexture({
      label: `${label} ${name}`,
      ...descriptor,
      usage: options.usage ?? usage,
    })
    made.push(created)
    bytes += textureBytesOf(descriptor) ?? 0
    return created
  }
  return {
    texture(
      name: string,
      size: readonly number[],
      format: GPUTextureFormat,
      options: TextureOptions = {},
    ) {
      return make(name, size, format, options).createView()
    },
    mipped(name: string, size: readonly number[], format: GPUTextureFormat, levels: number) {
      return mipViews(make(name, size, format, {}, levels), levels)
    },
    layered(
      name: string,
      size: readonly [number, number],
      format: GPUTextureFormat,
      layers: number,
    ) {
      return layerViews(make(name, [...size, layers], format, {}), layers)
    },
    image(
      name: string,
      size: readonly number[],
      format: GPUTextureFormat,
      options: TextureOptions = {},
    ) {
      return make(name, size, format, options)
    },
    buffer(name: string, words: number, kind: BufferKind, also = 0) {
      const size = bufferBytes(words)
      const created = device.createBuffer({
        label: `${label} ${name}`,
        size,
        usage: usageOf(kind) | also,
      })
      made.push(created)
      bytes += size
      return created
    },
    /** Bytes of all that was made. */
    bytes: () => bytes,
    /** The same, as a retire of the allocator whole declares them to the ledger (`retire`), which
     *  counts none of a resource it did not make itself. */
    get retiredBytes() {
      return bytes
    },
    destroy() {
      for (const resource of made) resource.destroy()
    },
  } satisfies ResourceAllocator & { bytes(): number; destroy(): void; retiredBytes: number }
}

/** The view the counting allocator hands back: none. */
const NONE_VIEW = undefined as unknown as GPUTextureView
const noneViews = (count: number) => Array.from({ length: count }, () => NONE_VIEW)

/** The allocator that makes nothing and counts what it is asked. */
export function countingAllocator() {
  let bytes = 0
  const count = (
    size: readonly number[],
    format: GPUTextureFormat,
    options: TextureOptions,
    levels?: number,
  ) => {
    bytes += textureBytesOf(descriptorOf(size, format, options, levels)) ?? 0
  }
  return {
    texture(
      _name: string,
      size: readonly number[],
      format: GPUTextureFormat,
      options: TextureOptions = {},
    ) {
      count(size, format, options)
      return undefined as unknown as GPUTextureView
    },
    mipped(_name: string, size: readonly number[], format: GPUTextureFormat, levels: number) {
      count(size, format, {}, levels)
      return { all: NONE_VIEW, levels: noneViews(levels) }
    },
    layered(
      _name: string,
      size: readonly [number, number],
      format: GPUTextureFormat,
      layers: number,
    ) {
      count([...size, layers], format, {})
      return { all: NONE_VIEW, layers: noneViews(layers) }
    },
    image(
      _name: string,
      size: readonly number[],
      format: GPUTextureFormat,
      options: TextureOptions = {},
    ) {
      count(size, format, options)
      return undefined as unknown as GPUTexture
    },
    buffer(_name: string, words: number) {
      bytes += bufferBytes(words)
      return undefined as unknown as GPUBuffer
    },
    bytes: () => bytes,
  } satisfies ResourceAllocator & { bytes(): number }
}
