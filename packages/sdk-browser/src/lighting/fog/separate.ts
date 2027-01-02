import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { layoutStagesOf } from '../../gpu/core/computeStages.ts'
import {
  FOG_BLUR_PASS,
  FOG_SEPARATE_PASS,
  FOG_UPSAMPLE_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../materials/surface/materialBlending.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import {
  listSwapped,
  type PreparedPipeline,
  startedFullscreenPipeline,
} from '../deferred/fullscreen.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import { blurMipCount } from './separatePlan.ts'
import { createFogTemporalGpu } from './separateTemporal.ts'
import { fogBlur, fogComposition, fogUpsample, heldTargets } from './separatePasses.ts'
import {
  SEPARATE_BLUR_BINDINGS as BLUR,
  SEPARATE_BLUR_CODE,
  SEPARATE_BLUR_ENTRIES,
  SEPARATE_COMPOSE_BINDINGS as COMPOSE,
  SEPARATE_COMPOSE_ENTRY,
  SEPARATE_SIDE_FORMAT,
  SEPARATE_UPSAMPLE_BINDINGS as UPSAMPLE,
  SEPARATE_UPSAMPLE_ENTRY,
  separateComposeWgsl,
  separateUpsampleWgsl,
} from './separateWgsl.ts'

/**
 * THE FOG DRAWN INTO TEXTURES OF ITS OWN (`separateWgsl.ts` says what each holds): the pass that
 * writes them, the chain of blurs that builds the colour texture's levels, and the pass that lays
 * the result over the lit image. The image's pass writes the first level and the side texture
 * (`compose`), the clouds are composed into the first level (`colourView`), `blur` builds the
 * other levels and `upsample` lays the texture over the image, the colour added and the image multiplied
 * by the alpha.
 */

/** The values the passes of an image read. */
export interface SeparateLook {
  /** The size of the rect the image draws, the corner of the textures (allocated at the largest size a scale change draws at). */
  readonly width: number
  readonly height: number
  /** The scale of the blur's taps: the view's resolution fraction. */
  readonly blurScale: number
  /** The share of the coarser level blended into each level, in [0, 1]. */
  readonly blurControl: number
  /** The most luminance a texel holds in the blur. */
  readonly maxLuminance: number
  /** The scale of the level a pixel reads. */
  readonly spread: number
  /** The scale and the power of the share of the image the scattering takes. */
  readonly amountScale: number
  readonly amountPower: number
}

/** The sampler the blur and the upsample read the colour texture's levels through. */
const blurSampler = (device: GPUDevice) =>
  device.createSampler({
    label: FOG_BLUR_PASS,
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  })

/** The composition's layout and its pipeline on a fog pass's layout, asked when that is first met and
 *  held with it. */
function composePipelines(device: GPUDevice, failed: (error: unknown) => void, fogSphere: boolean) {
  const fragment = GPUShaderStage.FRAGMENT
  const composeModule = device.createShaderModule({
    label: FOG_SEPARATE_PASS,
    code: wgslModule(separateComposeWgsl(fogSphere)),
  })
  const composeLayout = device.createBindGroupLayout({
    label: FOG_SEPARATE_PASS,
    entries: [
      computeTextureEntry(COMPOSE.sceneColor, 'unfilterable-float', '2d', fragment),
      computeUniformEntry(COMPOSE.scatter, {}, fragment),
      computeTextureEntry(COMPOSE.waterNormals, 'unfilterable-float', '2d', fragment),
      computeTextureEntry(COMPOSE.waterSurface, 'uint', '2d', fragment),
      computeTextureEntry(COMPOSE.waterCopy, 'unfilterable-float', '2d', fragment),
    ],
  })
  // The composition's pipeline is on the fog pass's layout, made when that is.
  const composes = new WeakMap<GPUBindGroupLayout, PreparedPipeline<GPURenderPipeline>>()
  const composeFor = (fogLayout: GPUBindGroupLayout) => {
    let made = composes.get(fogLayout)
    if (!made) {
      made = startedFullscreenPipeline(
        device,
        composeModule,
        [fogLayout, composeLayout],
        SEPARATE_COMPOSE_ENTRY,
        [{ format: HDR_FORMAT }, { format: SEPARATE_SIDE_FORMAT }],
        FOG_SEPARATE_PASS,
        failed,
        true,
      )
      composes.set(fogLayout, made)
    }
    return made
  }
  return { composeLayout, composeFor }
}

/** The upsample's layout and pipeline, asked now: the colour texture laid over the image. */
function upsamplePipeline(device: GPUDevice, failed: (error: unknown) => void) {
  const fragment = GPUShaderStage.FRAGMENT
  const upsampleLayout = device.createBindGroupLayout({
    label: FOG_UPSAMPLE_PASS,
    entries: [
      computeTextureEntry(UPSAMPLE.colour, 'float', '2d', fragment),
      computeTextureEntry(UPSAMPLE.side, 'unfilterable-float', '2d', fragment),
      computeSamplerEntry(UPSAMPLE.sampler, 'filtering', fragment),
      computeUniformEntry(UPSAMPLE.look, {}, fragment),
    ],
  })
  const upsample = startedFullscreenPipeline(
    device,
    device.createShaderModule({ label: FOG_UPSAMPLE_PASS, code: separateUpsampleWgsl }),
    upsampleLayout,
    SEPARATE_UPSAMPLE_ENTRY,
    [{ format: HDR_FORMAT, blend: { color: LIGHT_THROUGH, alpha: KEEP_ALPHA } }],
    FOG_UPSAMPLE_PASS,
    failed,
    true,
  )
  return { upsampleLayout, upsample }
}

/** The blur chain's three stages on one layout, their pipelines asked now. */
function blurStages(device: GPUDevice, failed: (error: unknown) => void) {
  const blurModule = device.createShaderModule({ label: FOG_BLUR_PASS, code: SEPARATE_BLUR_CODE })
  const blurEntries = [
    computeUniformEntry(BLUR.look),
    computeTextureEntry(BLUR.source, 'float'),
    computeSamplerEntry(BLUR.sampler, 'filtering'),
    computeStorageTextureEntry(BLUR.level, HDR_FORMAT),
  ]
  const makeStage = layoutStagesOf(device, FOG_BLUR_PASS)
  const [downsampleEntry, filterEntry, blendEntry] = SEPARATE_BLUR_ENTRIES
  const stages = {
    downsample: makeStage('down', blurModule, downsampleEntry, blurEntries),
    filter: makeStage('filter', blurModule, filterEntry, blurEntries),
    blend: makeStage('blend', blurModule, blendEntry, blurEntries),
  }
  for (const { pipeline } of Object.values(stages)) pipeline.prepare().catch(failed)
  return stages
}

/** The fog textures of a device: pipelines asked now, off the frame; the textures of the size the image's
 *  targets are allocated at, made again when it changes (the image draws a rect of their corner). */
export function createFogSeparateGpu(
  device: GPUDevice,
  failed: (error: unknown) => void,
  fogSphere: boolean,
) {
  const sampler = blurSampler(device)
  const compose = composePipelines(device, failed, fogSphere)
  const { upsampleLayout, upsample } = upsamplePipeline(device, failed)
  const temporal = createFogTemporalGpu(device, failed)
  const stages = blurStages(device, failed)
  // The pipelines an image's swap walks (`ready`) beside the composition's, the same on every fog
  // layout: held once.
  const chain = [
    upsample,
    stages.downsample.pipeline,
    stages.filter.pipeline,
    stages.blend.pipeline,
  ]
  // Made again with the textures: the composition's group and what the blur last wrote.
  const held = heldTargets(device, { stages, upsampleLayout, sampler }, () => {
    composition.forget()
    blurring.forget()
  })
  const composition = fogComposition(device, compose, held.current)
  const blurring = fogBlur(device, temporal, held.current)

  return {
    /** Whether the pipelines of an image are compiled, each swapped in otherwise, no frame held, their landing told `gate`
     *  (`listSwapped`), the composition's on `fogLayout`, the fog pass's, asked whatever the others answer. */
    ready: (fogLayout: GPUBindGroupLayout, gate: LandingGate) => {
      const composed = composition.ready(fogLayout, gate)
      return listSwapped(device, chain, gate) && composed
    },
    /** The textures for targets allocated at `width` × `height` with the scattering's blur chain or none. */
    allocate: (width: number, height: number, scattering: boolean) =>
      held.allocate(width, height, blurMipCount(width, height, scattering)),
    /** The first level of the colour texture, where the clouds are composed. */
    colourView: () => held.peek()?.colourFirst,
    get bytes() {
      return (held.peek()?.bytes ?? 0) + temporal.bytes
    },
    /** Whether the temporal filter's stage is compiled, swapped in otherwise. */
    temporalReady: temporal.ready,
    /** Lets go of the temporal filter's history, where the filter does not run. */
    releaseHistory: temporal.release,
    /** Draws the fog into the textures over the lit image `hdr`, the fog pass's group 0 `fogGroup` bound. */
    compose: composition.draw,
    /** Builds the colour texture's other levels (the blur chain) and writes the values the upsample reads;
     *  the second level is the temporal filter's where `filtered` asks it: true once it ran. */
    blur: blurring.run,
    /** Lays the colour texture's level the width names over `hdr`, once `blur` wrote the values it reads. */
    upsample: fogUpsample(upsample, held.current),
    dispose() {
      held.release()
      composition.dispose()
      temporal.dispose()
    },
  }
}

/** The fog's textures and passes of a device. */
export type FogSeparateGpu = ReturnType<typeof createFogSeparateGpu>
