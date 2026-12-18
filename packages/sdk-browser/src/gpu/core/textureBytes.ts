import { ceilDiv, mipSize } from '../../../../math/src/scalar/integers.ts'
import { textureExtent } from './textureExtent.ts'

/** The formats a texel at a time: every one but the block-compressed. */
type UncompressedFormat = Exclude<
  GPUTextureFormat,
  `bc${string}` | `etc2${string}` | `eac${string}` | `astc${string}`
>

/** Bytes per texel of every uncompressed format (the spec's texel block size), the compiler
 *  holding the table whole: a format the engine makes is never refused as unknown by the ledger. */
const BYTES_PER_TEXEL: Partial<Record<GPUTextureFormat, number>> = {
  ...{ r8unorm: 1, r8snorm: 1, r8uint: 1, r8sint: 1, stencil8: 1 },
  ...{ r16unorm: 2, r16snorm: 2, r16uint: 2, r16sint: 2, r16float: 2, depth16unorm: 2 },
  ...{ rg8unorm: 2, rg8snorm: 2, rg8uint: 2, rg8sint: 2 },
  ...{ r32uint: 4, r32sint: 4, r32float: 4 },
  ...{ rg16unorm: 4, rg16snorm: 4, rg16uint: 4, rg16sint: 4, rg16float: 4 },
  ...{ rgba8unorm: 4, 'rgba8unorm-srgb': 4, rgba8snorm: 4, rgba8uint: 4, rgba8sint: 4 },
  ...{ bgra8unorm: 4, 'bgra8unorm-srgb': 4 },
  ...{ rgb9e5ufloat: 4, rgb10a2uint: 4, rgb10a2unorm: 4, rg11b10ufloat: 4 },
  ...{ depth24plus: 4, 'depth24plus-stencil8': 4, depth32float: 4, 'depth32float-stencil8': 5 },
  ...{ rg32uint: 8, rg32sint: 8, rg32float: 8 },
  ...{ rgba16unorm: 8, rgba16snorm: 8, rgba16uint: 8, rgba16sint: 8, rgba16float: 8 },
  ...{ rgba32uint: 16, rgba32sint: 16, rgba32float: 16 },
} satisfies Record<UncompressedFormat, number>
/** Bytes per 4×4 block of the compressed formats: what T5 will allocate. */
const BYTES_PER_BLOCK: Partial<Record<GPUTextureFormat, number>> = {
  'bc1-rgba-unorm': 8,
  'bc1-rgba-unorm-srgb': 8,
  'bc4-r-unorm': 8,
  'bc3-rgba-unorm': 16,
  'bc3-rgba-unorm-srgb': 16,
  'bc5-rg-unorm': 16,
  'bc6h-rgb-ufloat': 16,
  'bc7-rgba-unorm': 16,
  'bc7-rgba-unorm-srgb': 16,
  'astc-4x4-unorm': 16,
  'astc-4x4-unorm-srgb': 16,
  'etc2-rgba8unorm': 16,
  'etc2-rgba8unorm-srgb': 16,
  'eac-rg11unorm': 16,
}

/** Bytes of one texel of `format`, as the device ledger counts it; 0 for a compressed format. */
export const texelBytesOf = (format: GPUTextureFormat) => BYTES_PER_TEXEL[format] ?? 0

/** Bytes a texel of `format` costs: its own, or a sixteenth of its 4×4 block's; 0 outside both
 *  tables. */
export const formatTexelCost = (format: GPUTextureFormat) =>
  BYTES_PER_TEXEL[format] ?? (BYTES_PER_BLOCK[format] ?? 0) / 16

/** Bytes of a texture, every mip level included; `null` on a format outside the table. */
export function textureBytesOf(
  descriptor: Partial<GPUTextureDescriptor> & Pick<GPUTextureDescriptor, 'size' | 'format'>,
): number | null {
  const perTexel = BYTES_PER_TEXEL[descriptor.format]
  const perBlock = BYTES_PER_BLOCK[descriptor.format]
  if (perTexel === undefined && perBlock === undefined) return null
  const [width, height, depth] = textureExtent(descriptor.size)
  const levels = descriptor.mipLevelCount ?? 1
  const volume = descriptor.dimension === '3d'
  let bytes = 0
  for (let level = 0; level < levels; level++) {
    const w = mipSize(width, level),
      h = mipSize(height, level),
      d = volume ? mipSize(depth, level) : depth
    bytes +=
      perTexel !== undefined ? w * h * d * perTexel : ceilDiv(w, 4) * ceilDiv(h, 4) * d * perBlock!
  }
  return bytes * (descriptor.sampleCount ?? 1)
}

/** Bytes of an optional target of a `width` × `height` frame, `texelBytes` a texel: a texel per
 *  pixel when `wanted`, a 1×1 stand-in otherwise. */
export const wantedTargetBytes = (
  width: number,
  height: number,
  wanted: boolean,
  texelBytes: number,
) => (wanted ? width * height : 1) * texelBytes

/** Bytes of a texture already made, from what it says of itself (`textureBytesOf`); 0 for a
 *  format outside the table, which the ledger counts as zero too. */
export const madeTextureBytes = (texture: GPUTexture) =>
  textureBytesOf({
    size: [texture.width, texture.height, texture.depthOrArrayLayers],
    format: texture.format,
    mipLevelCount: texture.mipLevelCount,
    sampleCount: texture.sampleCount,
    dimension: texture.dimension,
  }) ?? 0

/** Bytes of the textures (`madeTextureBytes`) and buffers (their size) in `made`. */
export const madeBytesOf = (made: Iterable<GPUTexture | GPUBuffer>) => {
  let bytes = 0
  for (const item of made) bytes += 'width' in item ? madeTextureBytes(item) : item.size
  return bytes
}
