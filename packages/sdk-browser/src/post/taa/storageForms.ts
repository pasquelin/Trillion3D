import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
} from '../../gpu/core/computeBindings.ts'
import { hasTextureFormatsTier1 } from '../../gpu/core/textureFormatsTier.ts'

/**
 * THE FORM OF THE LDR LUMA THE REPROJECTION WRITES FOR THE SPATIAL ANTI-ALIASER: a one-byte storage
 * texture where the device has `texture-formats-tier1` (the format is a storage format under it
 * only), else a storage buffer. One choice for a device (`lumaFormOf`), made with the history's
 * formats (`historyFormatsOf`, `historyShape.ts`), which the pipelines and layouts follow.
 */
export type StorageForm = 'texture' | 'buffer'

/** The storage textures per shader stage WebGPU guarantees a device that names no limit (the default of
 *  `maxStorageTexturesPerShaderStage`). */
export const GUARANTEED_STORAGE_TEXTURES = 4

/** The LDR luma's form on a device of `features`: a texture under `texture-formats-tier1`. The
 *  reprojection that writes it stores its word, its field's layers and the luma, three storage
 *  textures, within the four WebGPU guarantees a stage (`reprojectWgsl.ts`). */
export const lumaFormOf = (features: { has(name: string): boolean }): StorageForm =>
  hasTextureFormatsTier1(features) ? 'texture' : 'buffer'

/** What the LDR luma is, where its texture and buffer forms differ in the programs, the layouts and
 *  the targets. */
export interface StorageResource {
  /** The texture form's format. */
  readonly format: GPUTextureFormat
  /** The target's label. */
  readonly label: string
  /** The variable the anti-aliaser reads and the one the reprojection writes. */
  readonly variable: { readonly read: string; readonly write: string }
  /** The element of the buffer form as the reprojection writes it. */
  readonly written: string
  /** The words of the buffer form for `texels` texels. */
  readonly words: (texels: number) => number
  /** Bytes a texel takes in each form. */
  readonly texelBytes: Record<StorageForm, number>
}

/** The LDR luma the reprojection writes for the anti-aliaser to browse: an `r8unorm` texture, or the
 *  bytes of a buffer, four texels of a row a word, the first in the low byte, as such a texture holds
 *  it; each texel clears its byte and sets it with two atomics (`reprojectWgsl.ts`). */
export const LDR_LUMA: StorageResource = {
  format: 'r8unorm',
  label: 'Trillion3D TAA LDR luma',
  variable: { read: 'luma', write: 'lumaOut' },
  written: 'atomic<u32>',
  words: (texels) => ceilDiv(texels, 4),
  texelBytes: { texture: 1, buffer: 1 },
}

/** The declaration of the variable of `resource` in a program, at `binding`, in `form`, for
 *  `access`: the anti-aliaser's read or the reprojection's write. */
export const storageDeclaration = (
  resource: StorageResource,
  form: StorageForm,
  access: 'read' | 'write',
  binding: number,
) => {
  const { format, variable, written } = resource
  const at = `@group(0) @binding(${binding})`
  if (access === 'write')
    return form === 'texture'
      ? `${at} var ${variable.write}:texture_storage_2d<${format},write>;`
      : `${at} var<storage,read_write> ${variable.write}:array<${written}>;`
  return form === 'buffer'
    ? `${at} var<storage,read> ${variable.read}:array<u32>;`
    : `${at} var ${variable.read}:texture_2d<f32>;`
}

/** The bind group layout entry of `resource` at `binding`, in `form`, for `access`. */
export const storageEntry = (
  resource: StorageResource,
  form: StorageForm,
  access: 'read' | 'write',
  binding: number,
): GPUBindGroupLayoutEntry => {
  if (form === 'buffer')
    return computeBufferEntry(binding, access === 'write' ? 'storage' : 'read-only-storage')
  return access === 'write'
    ? computeStorageTextureEntry(binding, resource.format)
    : computeTextureEntry(binding, 'float')
}
