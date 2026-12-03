// The ray traced shadow of the projection (`../../rayTraced/`): which lights cast theirs by rays this image, and how it is taken into the masks the projection reads.
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  sceneRaysOf,
  type SceneRays,
} from '../../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import {
  encodeLocalRayTraced,
  encodeSunRayTraced,
  trimRayTraced,
  type LocalRayTraced,
  type SunRayTraced,
} from '../../rayTraced/rayTracedLocal.ts'
import { runRayTracedShadow, type RayTracedJob } from '../../rayTraced/rayTracedKit.ts'
import { shadowDenoiseReady } from '../../../../lighting/denoise/shadowDenoiseFrame.ts'
import {
  rayTracedDenoised,
  rayTracedSamples,
} from '../../../../lighting/shadows/rayTraced/rayTracedLights.ts'
import type { PerLightInputs } from '../projection/perLightPass.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { projectedLightRect } from '../projection/perLightScissor.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { rankOf } from './pagedShadowLightRank.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The lights that cast their shadow by rays this image: the scene trace the lighting made for it, and the rays a pixel casts to each light of the frame (0 for none). */
export interface RayTracedPlan {
  rays: SceneRays
  samples: number[]
  /** The lights whose ray traced shadow is denoised (`rayTracedDenoised`). */
  denoised: boolean[]
  /** Whether the denoiser runs this image (`shadowDenoiseReady`, decided once for the image): a denoised light keeps its plain trace where it does not. */
  canDenoise: boolean
  suns: boolean
  locals: boolean
}

/** The image's plan (`rayTracedPlan`), the one record every image that traces writes in place, its lists written by index to the
 *  image's lights and never shortened: a reader reads them for the lights of its frame alone. Its scene trace is let go at the
 *  frame's end (`letGoRayTracedPlan`). */
const imagePlan: RayTracedPlan = frameRecord({
  rays: undefined as never,
  samples: [],
  denoised: [],
  canDenoise: false,
  suns: false,
  locals: false,
})

/** The plan of the frame's `lights`, written in place (`imagePlan`); none while no light casts by rays or the lighting made no
 *  scene trace for this image (the lights keep their shadow maps). */
export function rayTracedPlan(
  frame: PagedShadowFrame,
  shadows: ShadowValues,
  lights: readonly PagedShadowProjectionLight[],
): RayTracedPlan | undefined {
  const { rt, plan } = frame
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  if (!rays) return undefined
  const suns = sunCount(lights)
  const traced = imagePlan
  const { samples, denoised } = traced
  traced.suns = traced.locals = false
  let anyDenoised = false
  for (let k = 0; k < lights.length; k++) {
    const light = rt.lights.store.light(plan.projected[k]!.id)
    const count = light ? rayTracedSamples(shadows, light) : 0
    const lightDenoised = !!light && rayTracedDenoised(shadows, light)
    samples[k] = count
    denoised[k] = lightDenoised
    anyDenoised ||= lightDenoised
    if (count > 0 && k < suns) traced.suns = true
    else if (count > 0) traced.locals = true
  }
  traced.canDenoise = anyDenoised && shadowDenoiseReady(rt)
  if (!traced.suns && !traced.locals) return undefined
  traced.rays = rays
  return traced
}

/** The image's plan lets go of its scene trace at the frame's end (`endFrameScratch`), written again by the next image that
 *  traces before any reads it: a stretch of images without rays, or a session closed, kept the scene's rays alive. */
export function letGoRayTracedPlan() {
  imagePlan.rays = undefined as never
}

/** The rectangle a light reaches, written by `projectedLightRect`. */
const lightRect = new Int32Array(4)

/** The suns of the image whose ray traced shadow is denoised (`encodeRayTracedSuns`): records kept once made and written in place,
 *  the list cut to the image's count — the same from image to image, its store kept. */
const denoisedSuns: SunRayTraced[] = frameRecord([])

/** A sun's plain trace (`runRayTracedShadow`), written in place at each sun. */
const plainSun: { -readonly [K in keyof RayTracedJob]: RayTracedJob[K] } = frameRecord({
  rank: 0,
  samples: 0,
  output: undefined as never,
  layerBase: 0,
})

/** The suns' ray traced shadow, after the projection wrote the suns' mask: each sun that casts by rays takes its into its layer of `sunMask` by the minimum (a denoised sun goes through the denoiser where it can run this image, through the
 *  plain minimum where it cannot, so that its shadow is never lost). Its jobs are kept records written in place, the mask named by
 *  none past the call. */
export function encodeRayTracedSuns(
  frame: PagedShadowFrame,
  encoder: GPUCommandEncoder,
  settings: ShadowValues,
  traced: RayTracedPlan,
  suns: number,
  sunMask: GPUTextureView,
  views: readonly GPUTextureView[],
) {
  const denoised = denoisedSuns
  let count = 0
  for (let k = 0; k < suns; k++) {
    const rank = rankOf(frame, k)
    if (traced.samples[k]! <= 0 || rank < 0) continue
    if (traced.denoised[k] && traced.canDenoise) {
      const job = (denoised[count++] ??= { rank: 0, samples: 0, key: 0, mask: sunMask, slot: 0 })
      job.rank = rank
      job.samples = traced.samples[k]!
      job.key = frame.plan.projected[k]!.id
      job.mask = sunMask
      job.slot = k
      continue
    }
    plainSun.rank = rank
    plainSun.samples = traced.samples[k]!
    plainSun.output = sunMask
    plainSun.layerBase = k
    runRayTracedShadow(frame.rt, encoder, settings, traced.rays, plainSun, views)
  }
  plainSun.output = undefined as never
  if (denoised.length !== count) denoised.length = count
  encodeSunRayTraced(frame.rt, encoder, frame.cam, settings, traced.rays, denoised, views)
  for (let k = 0; k < count; k++) denoised[k]!.mask = undefined as never
}

/** A local light's trace on the one-pass path (`encodeOnePassLocalRayTraced`), kept once made and written in place, the pixels
 *  it reaches a rectangle of its own (`reach`, its `rect`). */
type OnePassLocalRayTraced = LocalRayTraced & { readonly reach: [number, number, number, number] }

/** The one-pass path's local lights traced this image: records kept once made, the list cut to the image's count. */
const onePassLocals: OnePassLocalRayTraced[] = frameRecord([])

/** A record of `onePassLocals`, its rectangle its own. */
function onePassLocal(): OnePassLocalRayTraced {
  const reach: [number, number, number, number] = [0, 0, 0, 0]
  return {
    rank: 0,
    samples: 0,
    target: undefined as never,
    format: 'r8unorm',
    denoise: undefined,
    reach,
    rect: reach,
  }
}

/** The local lights' ray traced shadow on the one-pass path, taken into the capsule layers the projection reads, a view each light
 *  of the frame. Its jobs are kept records written in place (`onePassLocals`), their layers named by none past the call. */
export function encodeOnePassLocalRayTraced(
  frame: PagedShadowFrame,
  encoder: GPUCommandEncoder,
  traced: RayTracedPlan,
  lights: readonly PagedShadowProjectionLight[],
  layers: readonly GPUTextureView[],
  views: readonly GPUTextureView[],
) {
  const jobs = onePassLocals
  let count = 0
  // Read by index: a destructured pair walks an iterator, which the image would make.
  const width = frame.rt.gpu.targetSize[0],
    height = frame.rt.gpu.targetSize[1]
  for (let k = sunCount(lights); k < Math.min(lights.length, layers.length); k++) {
    const rank = rankOf(frame, k)
    const light = lights[k]!
    if (traced.samples[k]! <= 0 || rank < 0 || light.type === 'directional') continue
    // The pixels the light reaches, as the per-light path takes them: a light past the screen casts nothing.
    if (
      !projectedLightRect(
        lightRect,
        0,
        light.position,
        light.radius,
        frame.cam.view,
        frame.projection,
        frame.cam.perspective === 1,
        width,
        height,
      )
    )
      continue
    const job = (jobs[count++] ??= onePassLocal())
    job.rank = rank
    job.samples = traced.samples[k]!
    job.target = layers[k]!
    job.denoise = traced.denoised[k] ? frame.plan.projected[k]!.id : undefined
    const { reach } = job
    reach[0] = lightRect[0]!
    reach[1] = lightRect[1]!
    reach[2] = lightRect[2]!
    reach[3] = lightRect[3]!
  }
  if (jobs.length !== count) jobs.length = count
  encodeLocalRayTraced(
    frame.rt,
    encoder,
    frame.cam,
    frame.pagedShadow.state.maps.shadows,
    traced.rays,
    traced.canDenoise,
    jobs,
    views,
  )
  for (let k = 0; k < count; k++) jobs[k]!.target = undefined as never
}

/** The local lights' ray traced shadow on the per-light path, as the callback a light's projection takes (`PerLightInputs.afterMask`): taken into the light's layer of
 *  the mask over the pixels the light reaches. */
export function perLightRayTraced(
  frame: PagedShadowFrame,
  lights: readonly PagedShadowProjectionLight[],
  traced: RayTracedPlan,
  views: readonly GPUTextureView[],
): PerLightInputs['afterMask'] {
  const held = rayTracedOf(frame)
  held.lights = lights
  held.traced = traced
  held.views = views
  return held.run
}

/** What a frame's lights' layers take of the ray traced shadow (`perLightRayTraced`), this frame's:
 *  its lights, plan and views written over at each frame, a light's job one record in a list of one,
 *  its callback made with it — where each frame made a closure, and each light a job and its list. */
interface RayTracedLayers {
  lights: readonly PagedShadowProjectionLight[]
  traced: RayTracedPlan
  views: readonly GPUTextureView[]
  readonly jobs: [LocalRayTraced]
  readonly run: NonNullable<PerLightInputs['afterMask']>
}

const rayTracedLayers = new WeakMap<PagedShadowFrame, RayTracedLayers>()

/** No light and no view: what a frame's record names between two images. */
const NO_LIGHTS: readonly PagedShadowProjectionLight[] = []
const NO_VIEWS: readonly GPUTextureView[] = []

/** What `frame`'s layers were handed of the ray traced shadow let go at its end (`endFrameScratch`): its lights, its plan — the
 *  scene's rays in it — and the surfaces' views, written again by the next frame's `perLightRayTraced` before its callback runs. */
export function letGoRayTracedLayers(frame: PagedShadowFrame) {
  const held = rayTracedLayers.get(frame)
  if (!held) return
  held.lights = NO_LIGHTS
  held.traced = undefined as never
  held.views = NO_VIEWS
}

function rayTracedOf(frame: PagedShadowFrame) {
  return rayTracedLayers.get(frame) ?? rayTracedMade(frame)
}

/** `frame`'s record (`rayTracedLayers`), made and kept. Apart from the lookup: a function whose
 *  arguments a closure captures makes their context at each call, so the lookup that finds the
 *  record made would allocate one at every frame. */
function rayTracedMade(frame: PagedShadowFrame) {
  const made: RayTracedLayers = {
    lights: NO_LIGHTS,
    traced: undefined as never,
    views: NO_VIEWS,
    jobs: [{ rank: 0, samples: 0, target: undefined as never, format: 'rgba8unorm' }],
    run: (encoder, light, layer, rect) => {
      const { traced } = made
      const k = made.lights.indexOf(light)
      const rank = k < 0 ? -1 : rankOf(frame, k)
      if (rank < 0 || traced.samples[k]! <= 0) return
      const job = made.jobs[0]
      job.rank = rank
      job.samples = traced.samples[k]!
      job.target = layer
      job.denoise = traced.denoised[k] ? frame.plan.projected[k]!.id : undefined
      encodeLocalRayTraced(
        frame.rt,
        encoder,
        frame.cam,
        frame.pagedShadow.state.maps.shadows,
        traced.rays,
        traced.canDenoise,
        made.jobs,
        made.views,
        rect,
      )
      // Nothing of the light named past its draw.
      job.target = undefined as never
    },
  }
  rayTracedLayers.set(frame, made)
  return made
}

/** What the view lets go of while no light casts by rays, run once an image of the view: after the keeping delay (`trimRayTraced`), so that a gap of an image keeps the histories. */
export const idleRayTraced = (rt: WebgpuPagesRuntime) => trimRayTraced(rt.gpu, rt.run.frame)
