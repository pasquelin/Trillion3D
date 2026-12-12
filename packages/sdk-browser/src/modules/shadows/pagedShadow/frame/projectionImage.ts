// What the image's opaque projection is made of (`pagedShadowProject.ts`), the records every image writes in place — the frame's record
// of the shadows added to the per-light layers among them —, and their let-go at the frame's end (`pagedShadowFrameEnd.ts`): a module
// of their own, which the frame's end reads without loading the projection.
import { frameRecord } from '../../../../frame/frameRecord.ts'
import type { MaskDenoise } from './maskContributors.ts'
import type { PagedShadowFrameScratch } from './pagedShadowEncode.ts'
import type { PagedShadowMask } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import type { RayTracedPlan } from './pagedShadowRayTraced.ts'
import type { selfShadowLights } from './pagedShadowSelfShadow.ts'
import type { PagedShadowProjectionSource } from '../projection/projectionPass.ts'
import type { PerLightInputs } from '../projection/perLightPass.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import type { pagedShadowProjectionReserve } from '../projection/projectionStore.ts'

/** What the image's opaque projection is made of (`encodePagedShadowProjection`), refilled at each image (`projectionImage`). */
export interface ProjectionImage {
  /** The frame's projection context (`projectionContext`). */
  context: PagedShadowFrameScratch['context']
  /** The context's suns, its first lights. */
  suns: number
  /** The lights a pixel keeps in the one pass's mask (`shadowOnePassProjectionMaxLightsPerPixel`). */
  maxLights: number
  /** The strands' shadow of the classic shadows' lights (`classicHairShadow`). */
  hairShadow: GPUTextureView | undefined
  /** The lights that give the first-person pixels a self shadow; the surfaces' views where a local light gives one. */
  selfShadow: ReturnType<typeof selfShadowLights>
  selfLocals: GPUTextureView[] | undefined
  /** The lights that cast their shadow by rays. */
  traced: RayTracedPlan | undefined
  /** Whether an object casts a direct body shadow this image (`capsuleCastsDirect`), read once. */
  capsuleDirect: boolean
  /** Whether the image projects in one pass (`projectsOnePass`), and whether that pass is forced on the per-light path. */
  onePass: boolean
  forced: boolean
  /** The denoise's filter passes, the suns' and the local lights' (`denoiseIterationsOf`). */
  iterations: MaskDenoise['iterations']
  /** The penumbra the suns' disk spreads where they trace no ray (`sunPenumbraOf`); none otherwise. */
  penumbra: MaskDenoise['penumbra']
  mask: PagedShadowMask
  source: PagedShadowProjectionSource
  /** The words of the light grid's view part, and the shadowed lights' grid the marking pruned, where it has one. */
  gridWords: number
  grid: ReturnType<typeof pagedShadowProjectionReserve>['lightGrid'] | undefined
  /** The shadow mask denoise of the image, where a kind of light has passes (`projectionDenoise`). */
  denoise: MaskDenoise | undefined
  /** Whether the image's projection stands as the last one drew it (`projectionStanding`): its inputs the same, the pages settled. */
  standing: boolean
}

/** What the image's opaque projection is made of, the one record every image writes in place, made by one literal naming every
 *  field, each number a number from the first; its denoise passes a record of its own, written in place too. What it names of
 *  the frame is let go at the frame's end (`letGoProjectionImage`). */
export const projectionImage = frameRecord<ProjectionImage>({
  context: undefined as never,
  suns: 0,
  maxLights: 0,
  hairShadow: undefined,
  selfShadow: undefined as never,
  selfLocals: undefined,
  traced: undefined,
  capsuleDirect: false,
  onePass: false,
  forced: false,
  iterations: { suns: 0, locals: 0 },
  penumbra: undefined,
  mask: undefined as never,
  source: undefined as never,
  gridWords: 0,
  grid: undefined,
  denoise: undefined,
  standing: false,
})

/** The image's shadow mask denoise (`ProjectionImage.denoise`), the one record every image that denoises writes in place
 *  (`projectionDenoise`), its camera and target a record of its own. */
const imageDenoise = frameRecord<MaskDenoise>({
  view: {
    view: undefined as never,
    projection: undefined as never,
    width: 0,
    height: 0,
    depth: undefined as never,
    normals: undefined as never,
    gate: undefined as never,
  },
  iterations: projectionImage.iterations,
  penumbra: undefined,
})

/** The image's shadow mask denoise where a kind of light has passes (`image.iterations`) or the suns' disk spreads a penumbra
 *  (`image.penumbra`), none where neither: the one
 *  record every image writes in place (`imageDenoise`), over the camera and the size of its context and the depth and normals
 *  of its opaque source — where each image made the record and its view. */
export function projectionDenoise(
  image: Pick<ProjectionImage, 'context' | 'source' | 'iterations' | 'penumbra'>,
) {
  const { iterations, penumbra } = image
  if (!iterations.suns && !iterations.locals && !penumbra) return undefined
  const { context, source } = image
  const { view } = imageDenoise
  view.view = context.camera.view
  view.projection = context.camera.projection
  view.width = context.width
  view.height = context.height
  view.depth = source.depth
  view.normals = source.normalRough
  view.gate = context.gate
  imageDenoise.iterations = iterations
  imageDenoise.penumbra = penumbra
  return imageDenoise
}

/** What the image's projection named of the frame, let go at its end (`endFrameScratch`): its context, the strands' shadow, the
 *  views of the first-person pixels' local self shadow, the lights traced by rays, its masks, its opaque source, the shadowed
 *  lights' grid and its denoise, with the camera, the depth and the normals the denoise's view read — written again by the next
 *  image that projects before any reads them, where the module's records kept them past the frame: a stretch of frames with no
 *  shadow, or a set let go, kept the image's depth and normals, a strand system's shadow and the scene's rays alive. Its numbers
 *  and flags stay, its denoise passes' record too. */
export function letGoProjectionImage() {
  const image = projectionImage
  image.context = image.mask = image.source = undefined as never
  image.hairShadow = image.selfLocals = image.traced = image.grid = image.denoise = undefined
  const { view } = imageDenoise
  view.view = view.projection = view.depth = view.normals = view.gate = undefined as never
}

/** A callback a light's layer of the mask takes once projected (`PerLightInputs.afterMask`). */
type AfterMask = PerLightInputs['afterMask']

/** The shadows other casters add to a light's layer, this frame's: the capsules', the first-person
 *  self shadow's and the rays', any absent, run in that order by one callback made with the record. */
interface AfterMasks {
  capsule: AfterMask
  self: AfterMask
  rays: AfterMask
  readonly run: NonNullable<AfterMask>
}

/** Each frame's record of what is added to the layers (`afterMasksOf`), made once a view's frame: its callbacks let go at the
 *  frame's end (`letGoAfterMasks`). */
const afterMasks = new WeakMap<PagedShadowFrame, AfterMasks>()

/** The record of `frame`'s added shadows, written over at each frame: their callback the
 *  one made with it, none where none adds — where each frame chained them in closures of its own. */
export function afterMasksOf(
  frame: PagedShadowFrame,
  capsule: AfterMask,
  self: AfterMask,
  rays: AfterMask,
) {
  let held = afterMasks.get(frame)
  if (!held) {
    const made: AfterMasks = {
      capsule: undefined,
      self: undefined,
      rays: undefined,
      run: (encoder, light, layer, rect) => {
        made.capsule?.(encoder, light, layer, rect)
        made.self?.(encoder, light, layer, rect)
        made.rays?.(encoder, light, layer, rect)
      },
    }
    afterMasks.set(frame, (held = made))
  }
  held.capsule = capsule
  held.self = self
  held.rays = rays
  return capsule || self || rays ? held.run : undefined
}

/** What `frame`'s layers were handed to add let go at its end (`endFrameScratch`): the capsules', the self shadow's and the
 *  rays' callbacks, and what they name of the image, written again by the next frame's `afterMasksOf` before its callback runs. */
export function letGoAfterMasks(frame: PagedShadowFrame) {
  const held = afterMasks.get(frame)
  if (held) held.capsule = held.self = held.rays = undefined
}
