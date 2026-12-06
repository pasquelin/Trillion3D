import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { HAIR_LUT_FORMAT, HAIR_LUT_GROUP, HAIR_LUT_WGSL } from './hairLutWgsl.ts'
import { hairLutAbsorptions } from './hairLutSize.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The settings of the table (`hairLut*`). */
export interface HairTableSettings {
  readonly angles: number
  readonly roughnesses: number
  /** Slices along the absorption, taken down to the square below it. */
  readonly absorptions: number
  readonly sampleScale: number
}

const kernel = autoKernel(`${HAIR_STRANDS_PASS_PREFIX}scattering table`, HAIR_LUT_WGSL, 'hairLut')

/** A table the device holds: its texture, its view and the settings it was made for (a copy, its absorptions taken down to the
 *  square). */
export interface HairTable {
  readonly view: GPUTextureView
  readonly settings: HairTableSettings
  readonly bytes: number
  dispose(): void
}

/** Whether `lut` was made for `s`: another value of a setting that decides it, another table. Compared in place: an image that
 *  finds its table makes nothing. */
export const hairLutFor = (lut: HairTable | undefined, s: HairTableSettings) =>
  !!lut &&
  lut.settings.angles === s.angles &&
  lut.settings.roughnesses === s.roughnesses &&
  lut.settings.absorptions === hairLutAbsorptions(s.absorptions) &&
  lut.settings.sampleScale === s.sampleScale

/**
 * Makes the table of the fibre's average scattering for `settings` and encodes its integration on `encoder`: a
 * 3D texture whose texel holds the front and back scattering of a fibre seen at an angle, a roughness and an
 * absorption. None while its program compiles. The caller keeps the table while it is for the settings (`hairLutFor`)
 * and gives it back (`dispose`) when it changes: made once, it is read by every light of every image.
 */
export function createHairTable(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  settings: HairTableSettings,
): HairTable | undefined {
  const pipeline = kernel(device).get()
  if (!pipeline) return undefined
  const size: [number, number, number] = [
    settings.angles,
    settings.roughnesses,
    hairLutAbsorptions(settings.absorptions),
  ]
  const texture = device.createTexture({
    label: `${HAIR_STRANDS_PASS_PREFIX}scattering table`,
    dimension: '3d',
    size,
    format: HAIR_LUT_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  const params = uniformBuffer(device, `${HAIR_STRANDS_PASS_PREFIX}scattering table parameters`, 16)
  device.queue.writeBuffer(
    params,
    0,
    new Uint32Array([...size, Math.max(1, Math.round(settings.sampleScale))]),
  )
  const view = texture.createView()
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: sequentialEntries([{ buffer: params }, view]),
  })
  const pass = encoder.beginComputePass({ label: `${HAIR_STRANDS_PASS_PREFIX}scattering table` })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(
    ceilDiv(size[0], HAIR_LUT_GROUP),
    ceilDiv(size[1], HAIR_LUT_GROUP),
    ceilDiv(size[2], HAIR_LUT_GROUP),
  )
  pass.end()
  return {
    view,
    settings: {
      angles: settings.angles,
      roughnesses: settings.roughnesses,
      absorptions: size[2],
      sampleScale: settings.sampleScale,
    },
    bytes: size[0] * size[1] * size[2] * 8,
    // Each retired with its bytes: the image being encoded may still name it.
    dispose() {
      retire(device, texture)
      retire(device, params)
    },
  }
}
