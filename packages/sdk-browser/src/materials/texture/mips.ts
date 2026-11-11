import { MATERIAL_MIP_WGSL, materialFloatMipWgsl, type FloatMipFormat } from './mipsWgsl.ts'
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import type { PoolEncoding } from './blockFormats.ts'
import { BC6H_POOL, bc6hEncoder, workingFormat } from './bc6hEncoder.ts'
import { computeBufferEntry, computeTextureEntry } from '../../gpu/core/computeBindings.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'

/** The format a material chain's levels are stored in: an sRGB format has no storage binding, so a
 *  colour chain is `rgba8unorm` viewed as `rgba8unorm-srgb` for its reads and its copies. */
const MATERIAL_MIP_FORMAT = 'rgba8unorm'

/** Whether a chain of pool format `format` holds half floats or floats: stored, read and written
 *  in that format, its pool's own (`../virtual/scratch.ts`). */
export const floatMipFormat = (format: GPUTextureFormat): format is FloatMipFormat =>
  format === 'rgba16float' || format === 'rgba32float'

/** The format a material chain of pool format `format` is created in, and the views it needs: a
 *  float chain in its own, an eight-bit one as `rgba8unorm`, viewed in sRGB for a colour pool. */
export function materialMipTexture(format: GPUTextureFormat) {
  if (floatMipFormat(format)) return { format, viewFormats: [] }
  if (format !== MATERIAL_MIP_FORMAT && format !== `${MATERIAL_MIP_FORMAT}-srgb`)
    throw new Error('TEXTURE_MIPS_FORMAT')
  return {
    format: MATERIAL_MIP_FORMAT,
    viewFormats: format === MATERIAL_MIP_FORMAT ? [] : [format],
  } as const
}

/** The format a chain of pool format `format` is stored and written in (`materialMipTexture`). */
const storageOf = (format: GPUTextureFormat) =>
  floatMipFormat(format) ? format : MATERIAL_MIP_FORMAT

/** The view of `texture`'s mip `level`, in `format` when given. A view in another format than the
 *  texture's — a colour chain's sRGB reads — is sampled and nothing else: left to default, its usage
 *  would be the texture's, storage binding included, which WebGPU refuses on an sRGB format. */
export const levelView = (texture: GPUTexture, level: number, format?: GPUTextureFormat) =>
  texture.createView({
    baseMipLevel: level,
    mipLevelCount: 1,
    ...(format && format !== texture.format && { format, usage: GPUTextureUsage.TEXTURE_BINDING }),
  })

/**
 * Layouts and reduction programs, built ONCE per device and storage format; a pipeline once per
 * key, compiled off the thread before any texture reduces with it (`prepareHostReductions`).
 *
 * The mip chain is generated at every working texture: recompiling the same program and the same
 * layout at each made one pay a pipeline compilation per texture, on the very path that must
 * serve its tiles as fast as possible. The cache is held per device, so a lost device takes its
 * pipelines with it; it is built on the device itself (`sharedGpuDevice`), never on a session's
 * handle: it serves every session, and names none.
 *
 * A material level is a compute dispatch, the whole chain one compute pass (`mipBatch.ts`). A chain
 * of half floats or floats has the program of its format (`materialFloatMipWgsl`), whose levels
 * are read as unfilterable floats, as a 32-bit chain's must be.
 */
const materialProgram = oncePerDeviceKey((device: GPUDevice, storage: GPUTextureFormat) => {
  const visibility = GPUShaderStage.COMPUTE
  const floats = floatMipFormat(storage)
  const layout = device.createBindGroupLayout({
    entries: [
      computeTextureEntry(0, floats ? 'unfilterable-float' : 'float', '2d', visibility),
      computeBufferEntry(1, 'uniform', visibility),
      { binding: 2, visibility, storageTexture: { access: 'write-only', format: storage } },
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    module = device.createShaderModule({
      code: floats ? materialFloatMipWgsl(storage) : MATERIAL_MIP_WGSL,
    })
  const pipelines = preparedPipelines(
    (srgb: boolean) =>
      preparedComputeStage(
        device,
        pipelineLayout,
        module,
        'reduceLevel',
        floats ? {} : { srgb: Number(srgb) },
      ),
    (srgb) => `${Number(srgb)}`,
  )
  const turns = preparedPipelines(
    (flags: number) =>
      preparedComputeStage(device, pipelineLayout, module, 'turnLevel', {
        FLIP: flags & TEXEL_FLIP ? 1 : 0,
        PREMULTIPLY: flags & TEXEL_PREMULTIPLY ? 1 : 0,
      }),
    (flags) => `${flags}`,
  )
  return { layout, pipelines, turns }
})

/** The turns a host texture asks of raw texels, as bits (`turnFlags`). */
const TEXEL_FLIP = 1,
  TEXEL_PREMULTIPLY = 2
/** The turns host texture `map` asks of raw texels: none, the texels go up as they are. */
export const turnFlags = (map: Texture) =>
  (map.flipY ? TEXEL_FLIP : 0) | (map.premultiplyAlpha ? TEXEL_PREMULTIPLY : 0)

/** The pipeline storing level 0 of raw texels turned by `flags` (`turnLevel`) into a chain of pool
 *  format `format`, on its material layout, from `device`'s shared cache. A float chain takes a
 *  turn of no flag too: raw texels of the other float format, converted as they are stored. */
export const levelTurnPipeline = (device: GPUDevice, flags: number, format: GPUTextureFormat) =>
  materialProgram(sharedGpuDevice(device), storageOf(format)).turns.of(flags).get()

/** A material chain's pipeline on `device`'s shared cache — its pool format, checked when its
 *  working texture was made (`materialMipTexture`), says whether it encodes sRGB —, and its
 *  program's layout. */
const materialOf = (device: GPUDevice, format: GPUTextureFormat) => {
  const { layout, pipelines } = materialProgram(sharedGpuDevice(device), storageOf(format))
  return { layout, pipeline: pipelines.of(format !== storageOf(format)) }
}

/** The atlases a host texture's working texture reduces into (`../virtual/scratch.ts`). */
type HostKind = 'color' | 'data'

/** The turns of raw texels a chain of `format` prepares: flipped, premultiplied or both, and, for
 *  a float chain, none — raw texels of the other float format, stored as they are. */
const turnsOf = (format: GPUTextureFormat) =>
  floatMipFormat(format)
    ? [0, TEXEL_FLIP, TEXEL_PREMULTIPLY, TEXEL_FLIP | TEXEL_PREMULTIPLY]
    : [TEXEL_FLIP, TEXEL_PREMULTIPLY, TEXEL_FLIP | TEXEL_PREMULTIPLY]

/** Compiles off the thread what a host texture's mips take in the atlases `kinds` — their
 *  reductions, in the pool format of the lossless lane, which a host image fills, and of the
 *  half-float lane where `floats` (a host picture of half floats or floats, `../virtual/catalogue.ts`),
 *  half floats and their BC6H encoder where that pool holds BC6H blocks (`bc6hEncoder.ts`), and the
 *  turns of their raw texels —, before any such texture reduces; resolves once all have, a refused
 *  one asked again where it is used. */
export const prepareHostReductions = (
  device: GPUDevice,
  encoding: PoolEncoding,
  kinds: readonly HostKind[],
  floats = false,
) => {
  const formats = kinds.map((kind) => encoding.formatOf(kind, 'lossless'))
  const hdr = encoding.formatOf('color', 'hdr')
  if (floats) formats.push(workingFormat(hdr))
  const encoder = floats && hdr === BC6H_POOL ? [bc6hEncoder(device).stage.prepare()] : []
  return Promise.all([
    ...encoder,
    ...formats.flatMap((format) => [
      materialOf(device, format).pipeline.prepare(),
      ...turnsOf(format).map((flags) =>
        materialProgram(sharedGpuDevice(device), storageOf(format)).turns.of(flags).prepare(),
      ),
    ]),
  ]).then(
    () => {},
    () => {},
  )
}

/** The bind group layout and the compiled pipeline of a material chain of pool format `format`. */
export function materialMipPipeline(device: GPUDevice, format: GPUTextureFormat) {
  const { layout, pipeline } = materialOf(device, format)
  return { layout, pipeline: pipeline.get() }
}
