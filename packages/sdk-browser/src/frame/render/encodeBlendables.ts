import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { BlendableLocation } from '../../../../sdk-core/src/world/material/postProcessMaterial.ts'
import { customDepthWritesStencil } from '../../../../sdk-core/src/contracts/customDepthOptions.ts'
import { readCustomDepthSetting } from '../../../../sdk-core/src/contracts/customDepthOptions.ts'
import { readPostProcessMaterialSetting } from '../../../../sdk-core/src/contracts/postProcessMaterialOptions.ts'
import { HDR_FORMAT, DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { usablePostProgram } from '../../post/materials/postProgram.ts'
import { clocksReadBy } from '../../materials/graph/clocks.ts'
import type { PostCall } from '../../post/materials/postMaterials.ts'
import type {
  ChainedBlendable,
  WeightedBlendable,
} from '../../../../sdk-core/src/world/effect/blendables.ts'
import { webgpuEffects } from './effectsFrame.ts'
import { beautyImage } from '../prepare/lit.ts'
import { customDepthOf } from './encodeCustomDepth.ts'
import { frameRecord } from '../frameRecord.ts'

/** The revision an image drawn while the chain compiles keeps: no chain's, which count from 0. */
export const COMPILING = -1

/**
 * THE POST-PROCESS MATERIALS IN THE FRAME (`world.effects.blendables`, `material.postProcess`): at
 * each place the image offers them, the materials the chain holds for that location
 * (`Blendables.chainAt`) are drawn over the image there, in the order of their priority, each over
 * what the one before wrote — in the place of the tone mapper, the first alone
 * (`encodeReplacingTonemapper`) —, unless the settings turn them off (`postProcessMaterials`,
 * `postProcessDisableMaterials`). The places are the ones of the image's making, in its order: the
 * lit image ahead of the depth of field and after it (`sceneColorBeforeDof`, `sceneColorAfterDof`),
 * the resolved image after the temporal pass and the motion blur, ahead of the bloom
 * (`sceneColorBeforeBloom`), and the display image after the tone mapping
 * (`sceneColorAfterTonemapping`); the other places are drawn where their image is made
 * (`encodeLocations.ts`). A chain with no blendable at a place draws nothing, makes nothing and
 * returns the image it was given.
 */

/** Whether the settings let the materials draw. */
const materialsOn = (rt: WebgpuPagesRuntime) =>
  readPostProcessMaterialSetting(rt, 'postProcessMaterials') &&
  !readPostProcessMaterialSetting(rt, 'postProcessDisableMaterials')

/** The call for the materials of `location` on `input`, `size` pixels in textures of `extent`,
 *  written into an image of `output` pixels where it is not `size`; the encoder is set by the
 *  caller. */
export function callOf(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  location: BlendableLocation,
  chain: PostCall['chain'],
  input: GPUTextureView,
  format: GPUTextureFormat,
  size: readonly number[],
  extent: readonly number[],
  output?: readonly [number, number],
): PostCall {
  const { gpu, run } = rt
  const cam = run.gate.cam
  const custom = customDepthOf(rt)
  return {
    encoder,
    location,
    chain,
    input,
    format,
    frame: {
      projection: cam.projection,
      perspective: cam.perspective !== 0,
      image: [size[0], size[1], extent[0], extent[1]],
      scene: [gpu.targetSize[0], gpu.targetSize[1], gpu.allocatedSize[0], gpu.allocatedSize[1]],
      custom: custom ? [custom.size[0], custom.size[1]] : [1, 1],
      ...(output && { output }),
    },
    lit: gpu.hdrView!,
    depth: gpu.depthView!,
    customDepth: custom?.depth,
    customStencil: custom?.stencil,
    stencilAllocated: customDepthWritesStencil(readCustomDepthSetting(rt, 'customDepth')),
    clocks: run.graphClocks,
    preExposure: preExposureOf(rt).now,
    allowStencil: readPostProcessMaterialSetting(rt, 'postProcessAllowStencilTest'),
    allowBlend: readPostProcessMaterialSetting(rt, 'postProcessAllowBlendModes'),
  }
}

/** The chain's materials of `location`, none while there are none, the settings turn them off or their code has not arrived: then the
 *  image is drawn again once it has (`COMPILING`). */
export function materialsAt(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  location: BlendableLocation,
) {
  const chain = rt.context.effects?.blendables
  if (!chain?.size) {
    if (rt.gpu.effects?.materials.bytes) rt.gpu.effects.materials.release()
    return undefined
  }
  const materials = chain.chainAt(location)
  if (!materials.length || !materialsOn(rt)) return undefined
  const effects = webgpuEffects(rt, device)
  if (!effects) {
    rt.gpu.effectsRevision = COMPILING
    return undefined
  }
  return { materials, effects, all: chain.entries }
}

/**
 * The materials of `location` drawn over `input` — the lit image or the image the temporal pass resolved —, `size` pixels of textures
 * of `extent`; returns the image after them, `input` itself when none drew.
 */
export function encodeBlendablesOver(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  location: BlendableLocation,
  input: GPUTextureView,
  size: readonly number[],
  extent: readonly number[],
) {
  const at = materialsAt(rt, device, location)
  if (!at || !rt.gpu.hdrView || !rt.gpu.depthView) return input
  const call = callOf(rt, encoder, location, at.materials, input, HDR_FORMAT, size, extent)
  const output = at.effects.materials.apply(call, at.all)
  if (output !== input) rt.run.gpuDrawCalls += at.materials.length
  return output
}

/** Whether a blendable draws over the display image of this image: the composition then writes the display colour. Only for a beauty image
 *  whose chain holds, after the tone mapping, a material the settings let draw and whose code has arrived, the passes ready to draw it. */
export const displayBlendablesDrawn = (rt: WebgpuPagesRuntime) => {
  const chain = rt.context.effects?.blendables
  const { gpu } = rt
  return (
    !!chain?.size &&
    beautyImage(rt) &&
    !!gpu.effects &&
    !!gpu.hdrView &&
    !!gpu.depthView &&
    materialsOn(rt) &&
    DISPLAY_LOCATIONS.some((location) =>
      chain.chainAt(location).some(({ material }) => usablePostProgram(material)),
    )
  )
}

/** The places whose materials write the display image: in the place of the tone mapper, then after
 *  it. */
const DISPLAY_LOCATIONS = ['replacingTonemapper', 'sceneColorAfterTonemapping'] as const

/** The linear image each runtime's composition read this image, the one the materials in the place
 *  of the tone mapper read (`noteToneSource`): its view, its drawn size and its texture's. */
const toneSources = new WeakMap<
  object,
  { view: GPUTextureView; size: readonly number[]; extent: readonly number[] }
>()

/** Notes the linear image `view` the composition reads this image: at the display's size where
 *  the temporal pass resolved it (`accumulated`), else at the size drawn in the lit image's
 *  textures. */
export function noteToneSource(rt: WebgpuPagesRuntime, view: GPUTextureView, accumulated: boolean) {
  const { displaySize, targetSize, allocatedSize } = rt.gpu
  let noted = toneSources.get(rt)
  if (!noted) toneSources.set(rt, (noted = { view, size: targetSize, extent: allocatedSize }))
  noted.view = view
  noted.size = accumulated ? displaySize : targetSize
  noted.extent = accumulated ? displaySize : allocatedSize
}

/** The one material a chain runs in the place of the tone mapper, kept between images: a frame
 *  allocates no list for it. */
const replacing: ChainedBlendable[] = frameRecord([])

/** The material in the place of the tone mapper (`replacingTonemapper`), as Unreal runs it: one, the
 *  first of the chain's order whose graph is not refused, never a chain — each one's display colour
 *  would be read by the next as linear light. It reads the linear image the composition read, the
 *  one `noteToneSource` noted, and writes the display colour, at the display's size; the image it
 *  leaves, none where it drew nothing. */
function encodeReplacingTonemapper(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const location = 'replacingTonemapper'
  const at = materialsAt(rt, device, location),
    source = toneSources.get(rt)
  if (!at || !source || !rt.gpu.hdrView || !rt.gpu.depthView) return undefined
  const one = at.materials.find(({ material }) => usablePostProgram(material))
  if (!one) return undefined
  replacing[0] = one
  const output = rt.gpu.displaySize
  const call = callOf(
    rt,
    encoder,
    location,
    replacing,
    source.view,
    DISPLAY_FORMAT,
    source.size,
    source.extent,
    [output[0], output[1]],
  )
  const drawn = at.effects.materials.apply(call, at.all)
  return drawn === source.view ? undefined : { view: drawn, draws: 1 }
}

/**
 * The materials that write the display image — in the place of the tone mapper, over what the
 * composition wrote, then after it, over the image as it stands —, drawn into images of their own,
 * the last copied back over the display image `display` and the canvas it was presented to
 * (`presentation`). Returns the render passes encoded.
 */
export function encodeDisplayBlendables(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  display: GPUTextureView,
  presentation: GPUTextureView | undefined,
) {
  const replaced = encodeReplacingTonemapper(rt, device, encoder)
  const input = replaced?.view ?? display
  const location = 'sceneColorAfterTonemapping'
  const at = materialsAt(rt, device, location)
  const size = rt.gpu.displaySize
  let output = input,
    draws = replaced?.draws ?? 0
  if (at && rt.gpu.hdrView && rt.gpu.depthView) {
    const call = callOf(rt, encoder, location, at.materials, input, DISPLAY_FORMAT, size, size)
    output = at.effects.materials.apply(call, at.all)
    if (output !== input) draws += at.materials.length
  }
  const effects = rt.gpu.effects
  if (output === display || !effects) return 0
  effects.materials.copyOnto(encoder, output, display, presentation, size[0], size[1])
  return draws + 1
}

/** What the graph of a blendable's material reads, none where it has none, or none usable yet. */
const usesOfBlendable = ({ material }: WeightedBlendable) =>
  usablePostProgram(material)?.graph?.uses

/** The clocks the blendables' graphs read (`timeReadOf`), 0 for none: a quiet view is drawn again
 *  at each frame where one moved (`drawsEveryImage`, `clockMoves`). */
export function blendablesAnimated(rt: WebgpuPagesRuntime) {
  const chain = rt.context.effects?.blendables
  if (!chain?.size || !materialsOn(rt)) return 0
  return clocksReadBy(chain.entries, usesOfBlendable)
}
