import { loadOnlyUsage } from './loadOnlyTarget.ts'

/** What a storage texture asks beyond its label, size and format: `also` adds usage flags to its
 *  own (`COPY_SRC` for one copied out, `RENDER_ATTACHMENT` for one cleared or drawn by a render
 *  pass), `dimension` is a volume's `'3d'`, and `mips` its levels. Each one left out stays out of
 *  the descriptor. */
export interface StorageTextureOptions {
  readonly also?: GPUTextureUsageFlags
  readonly dimension?: GPUTextureDimension
  readonly mips?: number
}

/** The descriptor of a texture of `size` texels in `format`, labelled `label`, that a kernel writes
 *  and a later pass binds (`STORAGE_BINDING | TEXTURE_BINDING`, with `options`): what a caller that
 *  counts the bytes of a texture before making it (`textureBytesOf`) hands both, or a layer made
 *  again at each size describes. */
export function storageTextureDescriptor(
  label: string,
  size: GPUExtent3D,
  format: GPUTextureFormat,
  options: StorageTextureOptions = {},
): GPUTextureDescriptor {
  const descriptor: GPUTextureDescriptor = {
    label,
    size,
    format,
    usage: loadOnlyUsage() | (options.also ?? 0),
  }
  if (options.dimension !== undefined) descriptor.dimension = options.dimension
  if (options.mips !== undefined) descriptor.mipLevelCount = options.mips
  return descriptor
}

/** A texture of `size` texels in `format`, labelled `label`, that a kernel writes and a later pass
 *  binds (`STORAGE_BINDING | TEXTURE_BINDING`, with `options`): the sibling of
 *  `attachmentTexture`, which makes those a render pass draws. Its view, its bytes and its release
 *  stay with its caller, as they differ from one to the next. */
export const storageTexture = (
  device: GPUDevice,
  label: string,
  size: GPUExtent3D,
  format: GPUTextureFormat,
  options?: StorageTextureOptions,
) => device.createTexture(storageTextureDescriptor(label, size, format, options))
