import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { dispatchOn, startedComputeStage } from '../../../gpu/core/computeStages.ts'
import { programStarted } from '../../deferred/compileLedger.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { viewOf } from '../../../materials/surface/surfaceOutputs.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  INDIRECT_WORDS_BINDINGS,
  INDIRECT_WORDS_FLAG,
  INDIRECT_WORDS_FORMAT,
  indirectWordsEntries,
  indirectWordsProgram,
} from './indirectWordsWgsl.ts'
import { heldIndirectWords } from './indirectWordsHeld.ts'
import { viewProbeSettingsOf } from './settingsOf.ts'
import { viewProbesCut } from './cast.ts'
import { SCREEN_RAYS_OPENNESS } from './viewProbeLayout.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { exposureChange, preExposureOf } from '../../../post/exposure/pre.ts'

const NORMALS_VIEW = viewOf('normalRough')

/** What the lighting is told of the probes (`mode`, the bits of the parameters' mode word it reads): the setting's occlusion strengths and albedo ceiling, and the mode. */
export function tellLighting(
  deferred: Pick<NonNullable<WebgpuPagesRuntime['gpu']['deferred']>, 'setViewProbes'>,
  settings: ViewProbeSettings,
  mode: number,
) {
  const { values } = settings
  deferred.setViewProbes(
    settings.occlusionFoliageStrength,
    values.viewProbeOcclusionMaxAlbedo,
    values.viewProbeOcclusionIntensity,
    mode,
  )
}

/** The lighting told the probes left it nothing this image: it reads their occlusion alone, which is none, over the sky light's irradiance (mode bit 0),
 *  never the black a pixel the probes could not read has where they gather — except where the host switched the probes off under a bounce it asked (`viewProbesCut`):
 *  their light is then told, none of it left, so the pixels are black. The probes' pass
 *  tells it where it skips an image it casts in (`modules/bounce/viewProbes/frame.ts`); an image that casts none tells it through `castNoProbes`. */
export function leaveToSkyLight(rt: WebgpuPagesRuntime, settings: ViewProbeSettings) {
  if (rt.gpu.deferred) tellLighting(rt.gpu.deferred, settings, viewProbesCut(rt) ? 0 : 1)
}

/** An image that casts no view probe — their pass casting none (`viewProbesCast`, `modules/bounce/viewProbes/frame.ts`), or the
 *  bounce's code absent (the pre-light step) —: the lighting told the probes left it nothing (`leaveToSkyLight`), and no count of an
 *  image before kept as this one's (`ViewProbeStore.metrics`). The one rule of both. */
export function castNoProbes(rt: WebgpuPagesRuntime) {
  leaveToSkyLight(rt, viewProbeSettingsOf(rt))
  if (rt.bounce.screen) rt.bounce.screen.metrics = undefined
}

/** The mode these words tell the lighting (`viewProbes.w`): their light, not the sky light's over their occlusion (bit 0 clear); no back of a thin sheet gathered (bit 1); no occlusion for the lighting to apply (bit 2) —
 *  the openness is in the bent normal, which the specular occlusion reads — or, where the words hold an occlusion the lighting applies (`appliesOcclusion`), the same without bit 2. */
const WORDS_MODE_OCCLUDING = 2
const WORDS_MODE = WORDS_MODE_OCCLUDING + 4

/** What gathered the pixels' indirect light, as the writer reads it: textures of the mean radiance by texel (`light`, its alpha saying the texel answered where `alphaAnswers`), of the rough specular's radiance
 *  and of the openness (read where `openTexture`), a texel every `reduction` pixels (the texel t at the pixel t times the reduction), and the pre-exposure the source holds its radiance under,
 *  which the writer brings to the image's (`exposureChange`): the lighting takes that out of every word it reads, the view probes' as these. */
export interface IndirectSource {
  light: GPUTextureView
  rough: GPUTextureView
  open: GPUTextureView
  reduction: number
  alphaAnswers: boolean
  openTexture: boolean
  /** The pixels a texel of the openness stands for along an axis where that is not the light's `reduction`, zero where it is. */
  openReduction: number
  /** Whether the openness texture holds the bent normal's word (`spBentPack`) of the pixel's own texel, else an amount. */
  openBent: boolean
  /** The pre-exposure the source's light is held under: 1 for the scene's light (the field's gather), the image's for light kept under it (the reservoirs', the screen's). */
  preExposure: number
  /** Whether the lighting applies the occlusion the words hold (the field's near occlusion), else it finds it applied already (the screen's own light). */
  appliesOcclusion: boolean
  /** Whether the openness is the share of the light's own rays that met no surface, the one the ambient light comes through (`screenAmbientOpen`). */
  opensAmbient?: boolean
}

/** @internal The mode the words of `source` tell the lighting. Exported for ambientOpen.test.ts. */
export const wordsMode = (source: Pick<IndirectSource, 'appliesOcclusion' | 'opensAmbient'>) =>
  (source.appliesOcclusion ? WORDS_MODE_OCCLUDING : WORDS_MODE) +
  (source.opensAmbient ? SCREEN_RAYS_OPENNESS : 0)

/** The writer's kernels for a device, with an amount or with the bent normal's word as the openness: started off the frame, swapped in by
 *  the images that write (`writeIndirectWords`), none until compiled. */
const writerKernels = oncePerDevice((device: GPUDevice) => {
  const make = (bent: boolean) => {
    const label = `Trillion3D indirect words${bent ? ' bent' : ''}`
    const layout = device.createBindGroupLayout({ label, entries: indirectWordsEntries(bent) })
    return {
      layout,
      stage: startedComputeStage(
        device,
        [layout],
        indirectWordsProgram(bent),
        'indirectWords',
        label,
      ),
    }
  }
  return { amount: make(false), bent: make(true) }
})

const paramWords = new Uint32Array(4)
const paramFloats = new Float32Array(paramWords.buffer)

function heldOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const size = rt.gpu.targetSize
  const width = size[0],
    height = size[1]
  let state = heldIndirectWords.get(rt.gpu)
  if (state && state.size[0] === width && state.size[1] === height) return state
  heldIndirectWords.release(rt.gpu)
  const texture = device.createTexture({
    label: 'Trillion3D indirect words',
    size: [width, height],
    format: INDIRECT_WORDS_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  state = {
    device,
    texture,
    view: texture.createView(),
    params: uniformBuffer(device, 'Trillion3D indirect words parameters', 16),
    size: [width, height],
    frame: -1,
    group: undefined,
    identity: createWebgpuBindIdentity(),
  }
  heldIndirectWords.set(rt.gpu, state)
  return state
}

/** The writer's pass descriptor: one, never one an image. */
const WORDS_PASS: GPUComputePassDescriptor = { label: 'Trillion3D indirect words' }

/**
 * THE ONE WRITE OF THE WORDS THE LIGHTING READS OF THE PIXELS' INDIRECT LIGHT, for a source other than the view probes (`indirectSourceOf`): the diffuse grid's gather, the screen's own
 * indirect light. It encodes the writer (`indirectWordsProgram`) over the image, so that this image's lighting reads `indirectWordsView`. Nothing while the writer compiles or the frame lacks the
 * surfaces: the lighting then takes the sky light's irradiance. The writer is swapped in while it compiles (`programStarted`): started, no image waiting
 * for it, the first one included (#1677), a page's read waiting for it and its landing drawing a view at rest again. Answers
 * whether it wrote.
 */
export function writeIndirectWords(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  source: IndirectSource,
) {
  const surfaces = rt.gpu.surfaces
  const kernels = writerKernels(device)
  const kernel = source.openBent ? kernels.bent : kernels.amount
  if (!surfaces || !programStarted(device, kernel.stage, rt.run.gate)) return false
  const state = heldOf(rt, device)
  paramWords[0] = source.reduction
  paramWords[1] =
    (source.alphaAnswers ? INDIRECT_WORDS_FLAG.alphaAnswers : 0) |
    (source.openTexture ? INDIRECT_WORDS_FLAG.openTexture : 0)
  // The lighting reads the words under the image's pre-exposure, as the view probes keep theirs (`unPreExposed`).
  paramFloats[2] = exposureChange(preExposureOf(rt).now, source.preExposure)
  paramWords[3] = source.openReduction
  device.queue.writeBuffer(state.params, 0, paramWords)
  const normals = surfaces.views()[NORMALS_VIEW]
  const { next } = state.identity
  next[0] = normals
  next[1] = source.light
  next[2] = source.rough
  next[3] = source.open
  if (!state.group || state.identity.moved()) {
    const B = INDIRECT_WORDS_BINDINGS
    state.group = device.createBindGroup({
      layout: kernel.layout,
      entries: [
        { binding: B.normals, resource: normals },
        { binding: B.light, resource: source.light },
        { binding: B.rough, resource: source.rough },
        { binding: B.open, resource: source.open },
        { binding: B.params, resource: { buffer: state.params } },
        { binding: B.words, resource: state.view },
      ],
    })
  }
  const pass = encoder.beginComputePass(WORDS_PASS)
  dispatchOn(pass, kernel.stage, state.group, ceilDiv(state.size[0], 8), ceilDiv(state.size[1], 8))
  pass.end()
  state.frame = rt.run.frame
  if (rt.gpu.deferred) tellLighting(rt.gpu.deferred, viewProbeSettingsOf(rt), wordsMode(source))
  return true
}
