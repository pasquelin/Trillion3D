/**
 * WHAT THE SAMPLED LIGHTING LEAVES OTHER OWNERS, always loaded: its code writes each record here as
 * it encodes, the owners read it, and a runtime whose code is absent reads none — the lit contract's
 * cut off (`litLast`), no samples for the shadow maps' marking, no volume for the fog's scatter and
 * the translucent light volume's injection, no draw for the hair strands. Its code, fetched with the
 * `sampledLights` family (`./sampledLightsCode.ts`), lends what those owners call in their own passes
 * (`lendSampledLights`) as it loads. Every record is the runtime's, held weakly by it, and forgotten
 * at the module's stop (`forgetSampled`).
 */
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import type { HairNodes, HairVoxelSet, HairVoxelSettings } from '../hair/view/engine.ts'
import type {
  PagedShadowMarkingFrontSamples,
  PagedShadowMarkingSamples,
} from '../shadows/engine.ts'
import type { Cascade } from '../translucentLightVolume/engine.ts'
import { SAMPLED_GROUP } from '../../lighting/lightSampling/layout.ts'
import type { SampledSamples } from './sampledLights.ts'
import type { SampledVolumeBinding } from './volume.ts'

/** Whether the last lit pass of a runtime was lit with the sampled light: only then do the lit passes
 *  leave the lights to it (`sampledLightsKey`). None for a runtime whose code is absent, or whose
 *  sampled lighting was off at its last lit pass. */
const lit = new WeakMap<WebgpuPagesRuntime, boolean>()

/** Writes whether the lit pass of the image just encoded was lit with the sampled light, `undefined`
 *  where the sampled lighting was off for it. */
export function holdLit(rt: WebgpuPagesRuntime, on: boolean | undefined) {
  if (on === undefined) lit.delete(rt)
  else lit.set(rt, on)
}

/** Whether the last lit pass of `rt` was lit with the sampled light. */
export const litLast = (rt: WebgpuPagesRuntime) => lit.get(rt) === true

/** The image each runtime last packed the nearest translucent layer's light in, where the blend's
 *  fragments read it (`packFrontLight`). */
const frontPacked = new WeakMap<WebgpuPagesRuntime, number>()

/** Keeps that image `image` packed the layer's light. */
export const holdFrontPacked = (rt: WebgpuPagesRuntime, image: number) =>
  void frontPacked.set(rt, image)

/**
 * Whether this image packed the nearest translucent layer's light where the blend's fragments read
 * it (`BlendView.frontLit`): only then do they read it. An image that packed none — its kernel
 * compiling, the layer's lighting not ready, the code absent — leaves there the light the last pack
 * left, still marked lit, and its fragments walk the layer's lights instead, as the opaque passes
 * walk theirs while the sampled lighting cannot light them.
 */
export const frontLightPacked = (rt: WebgpuPagesRuntime) => frontPacked.get(rt) === rt.run.frame

/** The samples a samples phase encoded before the shadow maps left, with the image it was encoded for. */
type Early = {
  frame: number
  samples: Pick<SampledSamples, 'geometry' | 'samples' | 'params'>
  /** What the marking reads of them, written in place at each ask (`markingOf`). */
  readonly marking: PagedShadowMarkingFrontSamples & { workgroups: [number, number] }
}

/** The image whose samples phase was encoded before the shadow maps, per runtime, with what that
 *  phase left: the surfaces', and the nearest translucent layer's. */
const early = {
  surface: new WeakMap<WebgpuPagesRuntime, Early>(),
  front: new WeakMap<WebgpuPagesRuntime, Early>(),
}

/** Keeps what the samples phase of `layer`, encoded before the shadow maps, left for image `frame`. */
export function holdEarlySamples(
  rt: WebgpuPagesRuntime,
  layer: keyof typeof early,
  frame: number,
  samples: Early['samples'],
) {
  const held = early[layer].get(rt)
  if (!held) {
    const marking = { workgroups: [0, 0] } as unknown as Early['marking']
    early[layer].set(rt, { frame, samples, marking })
    return
  }
  held.frame = frame
  held.samples = samples
}

/** The image the nearest translucent layer's samples phase was last encoded before the shadow maps
 *  for, none before. */
export const earlyFrontFrame = (rt: WebgpuPagesRuntime) => early.front.get(rt)?.frame

/** The samples a marking marks pages from: their texture and parameters, and the workgroups that
 *  cover them. */
function markingOf(held: Early) {
  const { geometry, samples, params } = held.samples
  const { marking } = held
  marking.texture = samples
  marking.params = params
  marking.workgroups[0] = ceilDiv(geometry.sampleView[0], SAMPLED_GROUP)
  marking.workgroups[1] = ceilDiv(geometry.sampleView[1], SAMPLED_GROUP)
  return marking
}

/** The samples the shadow maps' marking marks pages from this image, none when the samples phase was
 *  not encoded before them. */
export function sampledMarkingSamples(
  rt: WebgpuPagesRuntime,
): PagedShadowMarkingSamples | undefined {
  const held = early.surface.get(rt)
  if (!held || held.frame !== noiseFrame(rt)) return undefined
  return markingOf(held)
}

/** The nearest translucent layer's samples the marking marks pages from this image, with the layer's
 *  depth they stand on; none when its samples phase was not encoded before the marking. */
export function sampledMarkingFrontSamples(
  rt: WebgpuPagesRuntime,
): PagedShadowMarkingFrontSamples | undefined {
  const held = early.front.get(rt)
  const front = rt.gpu.reflection?.front
  if (!held || !front || held.frame !== noiseFrame(rt)) return undefined
  const marking = markingOf(held)
  marking.depth = front.views.depth
  return marking
}

/** What a layer's early samples phase left let go: its samples, their texture and parameters and the
 *  layer's depth the marking was handed, the record kept to be written again; no image is answered
 *  from it any more. */
function letGoEarly(held: Early | undefined) {
  if (!held) return
  held.frame = -1
  held.samples = undefined as never
  const { marking } = held
  marking.texture = marking.depth = undefined as never
  marking.params = undefined as never
}

/** What the samples phases encoded before the shadow maps left let go, once the image's lighting
 *  read it (the lit pass, after both layers are lit): no record names the image's samples past it,
 *  so once the samples are no longer marked from, the last image's are held by none. */
export function letGoEarlySamples(rt: WebgpuPagesRuntime) {
  letGoEarly(early.surface.get(rt))
  letGoEarly(early.front.get(rt))
}

/** The fog's volume each runtime's last image drew its samples into. */
const fogVolumes = new WeakMap<WebgpuPagesRuntime, SampledVolumeBinding>()

/** Keeps the fog's volume this image drew, `undefined` where it drew none. */
export function holdVolumeFog(rt: WebgpuPagesRuntime, binding: SampledVolumeBinding | undefined) {
  if (binding) fogVolumes.set(rt, binding)
  else fogVolumes.delete(rt)
}

/** The fog's volume of this image if its samples were drawn: what the fog's scatter and the
 *  translucent light volume's injection read. */
export function sampledVolumeFog(rt: WebgpuPagesRuntime) {
  const binding = fogVolumes.get(rt)
  return binding && binding.drawn === binding.image && binding.image === rt.run.frame
    ? binding
    : undefined
}

/** The draws of the strands' samples the hair's lighting reads, and how many each sample holds. */
export interface SampledHair {
  readonly draws: GPUBuffer
  /** The draws of a sample (4 at most) and whether the directional lights are drawn too: the word
   *  `HairLightParams` holds. */
  readonly word: number
}

/** What the code lends the owners that call it inside their own passes, once it arrived: the
 *  translucent light volume's own cells sampled into its injection's pass, and the hair strands' draws. */
export interface SampledLent {
  translucencyCells(
    rt: WebgpuPagesRuntime,
    cam: EngineCamera,
    pass: GPUComputePassEncoder,
    cascades: readonly Cascade[],
    dim: number,
  ): SampledVolumeBinding | undefined
  hairReady(
    rt: WebgpuPagesRuntime,
    device: GPUDevice,
    voxel: HairVoxelSettings | undefined,
  ): boolean
  encodeHair(
    rt: WebgpuPagesRuntime,
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    nodes: HairNodes,
    viewBuffer: GPUBuffer,
    eye: ArrayLike<number>,
    voxels: { set: HairVoxelSet; settings: HairVoxelSettings } | undefined,
    fibre: { lut: GPUTextureView; sampler: GPUSampler; components: number },
  ): SampledHair
}

/** What the code lent, none before it arrived. */
let lent: SampledLent | undefined

/** Lends the code's calls (`SampledLent`): told once, by the code as its family loads it. */
export const lendSampledLights = (code: SampledLent) => void (lent = code)

/** The translucent light volume's own cells sampled into `pass` (`SampledLent.translucencyCells`): none
 *  while the code is absent, the injection then lighting the cells by the walk of their lists. */
export const sampledTranslucencyCells: SampledLent['translucencyCells'] = (
  rt,
  cam,
  pass,
  cascades,
  dim,
) => lent?.translucencyCells(rt, cam, pass, cascades, dim)

/** Whether the strands are lit by the sampled lighting this image (`SampledLent.hairReady`): never
 *  while the code is absent, the strands then lit by the walk of their cell's lights. */
export const sampledHairLit: SampledLent['hairReady'] = (rt, device, voxel) =>
  lent?.hairReady(rt, device, voxel) ?? false

/** The strands' draws (`SampledLent.encodeHair`): encoded only where `sampledHairLit` holds, so
 *  never while the code is absent. */
export const encodeHairSamples: (
  ...call: Parameters<SampledLent['encodeHair']>
) => SampledHair | undefined = (rt, device, encoder, nodes, viewBuffer, eye, voxels, fibre) =>
  lent?.encodeHair(rt, device, encoder, nodes, viewBuffer, eye, voxels, fibre)

/** Forgets every record `rt` holds here (the module's stop); answers whether its last lit pass ran
 *  the sampled lighting, the image after then drawn again by the walked lights. */
export function forgetSampled(rt: WebgpuPagesRuntime) {
  const held = lit.has(rt)
  lit.delete(rt)
  frontPacked.delete(rt)
  early.surface.delete(rt)
  early.front.delete(rt)
  fogVolumes.delete(rt)
  return held
}
