import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import {
  encodeShadowDenoise,
  releaseShadowSignal,
  trimShadowDenoise,
  type ShadowDenoiseJob,
} from '../../../lighting/denoise/shadowDenoiseFrame.ts'
import { idleTooLong } from '../../../gpu/core/idleKeep.ts'
import { localMaskMerge, type LocalMaskFormat, type LocalMaskLayers } from '../localMaskMerge.ts'
import type { SelfShadowRect } from '../firstPerson/selfShadowWindow.ts'
import {
  lastTracedAt,
  releaseRayTracedGroups,
  runRayTracedShadow,
  type RayTracedJob,
} from './rayTracedKit.ts'
import { frameRecord, type Written } from '../../../frame/frameRecord.ts'
import { RAY_TRACED_MERGE_ENTRY, rayTracedMergeProgram } from './rayTracedWgsl.ts'

/** One light to give a ray traced shadow: its rank in the light buffer, the rays a pixel casts to it, and, for a local light, the mask (a view of the format) it is taken into; `denoise` names its key where its shadow is denoised. */
export interface LocalRayTraced {
  rank: number
  samples: number
  target: GPUTextureView
  format: LocalMaskFormat
  denoise?: string | number
  /** The pixels the light reaches (the first column and row, one past the last); the call's scissor where absent. */
  rect?: SelfShadowRect
}

const merger = localMaskMerge({
  label: 'Trillion3D ray traced shadow merge',
  passLabel: 'pagedShadow.rayTracedShadow.merge',
  entry: RAY_TRACED_MERGE_ENTRY,
  module: (device) =>
    device.createShaderModule({
      label: 'Trillion3D ray traced shadow merge',
      code: rayTracedMergeProgram(),
    }),
})

/** A view's textures of the traced lights let go (retired). */
export function releaseRayTracedLocal(gpu: { viewKey?: object }) {
  releaseRayTracedGroups(gpu)
  merger.release(gpu)
}

/** What a view lets go of while it traces nothing, on the one stamp of its last traced image: the denoiser's idle histories and, once it has traced nothing for `IDLE_KEEP_IMAGES` images, the lights' textures and the denoiser's state. A one-image gap lets go of nothing. */
export function trimRayTraced(gpu: { viewKey?: object }, frame: number) {
  const last = lastTracedAt(gpu)
  // A view that never traced (or lost its stamp with its rays) has no use for the shadows' denoiser state (the occlusion's stands with its own owner).
  if (last === undefined) releaseShadowSignal(gpu)
  else if (idleTooLong(frame, last)) {
    releaseRayTracedLocal(gpu)
    releaseShadowSignal(gpu)
  } else {
    trimShadowDenoise(gpu, frame)
    merger.keep(gpu, frame)
  }
}

/** A sun to give a denoised ray traced shadow: its rank, the rays a pixel casts to it, its key and the layer of the suns' mask it is taken into. */
export interface SunRayTraced {
  rank: number
  samples: number
  key: string | number
  mask: GPUTextureView
  slot: number
}

/** The kernel's run of a light (`runRayTracedShadow`), written in place at each trace and its
 *  textures let go after it. */
const run: Written<RayTracedJob> = frameRecord({
  rank: 0,
  samples: 0,
  output: undefined as unknown as GPUTextureView,
  hits: undefined,
  layerBase: 0,
  rect: undefined,
})

/** Whether each light of a call ran (`traceInto`), written by index. */
const traced: boolean[] = frameRecord([])

/** A job of the denoiser held from image to image, with the place in the suns' mask a sun's is
 *  taken into (`sun`, this record's `into` for a sun, none for a local light). */
interface HeldDenoiseJob extends ShadowDenoiseJob {
  readonly into: { mask: GPUTextureView; slot: number }
}

/** The denoiser's jobs of a call, held and written in place by index (`queueDenoise`): the call
 *  hands the denoiser its count, so no image makes a list or a record, and lets their textures go
 *  once it is encoded (`letGoQueue`). */
const queue: HeldDenoiseJob[] = frameRecord([])

/** The first `count` jobs of the queue let go of what their image named: no texture held past it. */
function letGoQueue(count: number) {
  for (let at = 0; at < count; at++) {
    const job = queue[at]!
    job.visibility = job.hits = job.into.mask = undefined as never
    job.rect = job.sun = undefined
  }
}

/** The drawn image's rect where a call names no scissor, written in place at each call. */
const whole: [number, number, number, number] = frameRecord([0, 0, 0, 0])

/**
 * @internal The job at `at` of the denoiser's queue written for one light's layer — its denoise `key`, its
 * rank, its `rect` (read during the call alone, `ShadowDenoiseJob.rect`), the layer's `visibility`
 * and `hits` and, for a `sun`, the layer of the suns' mask it is taken into —, its record made
 * once and written again at each image. The queue.
 */
export function queueDenoise(
  at: number,
  key: string | number,
  rank: number,
  rect: SelfShadowRect | undefined,
  visibility: GPUTextureView,
  hits: GPUTextureView,
  sun?: { readonly mask: GPUTextureView; readonly slot: number },
) {
  const job = (queue[at] ??= {
    key,
    rank,
    visibility,
    hits,
    into: { mask: visibility, slot: 0 },
  })
  job.key = key
  job.rank = rank
  job.rect = rect
  job.visibility = visibility
  job.hits = hits
  if (sun) {
    job.into.mask = sun.mask
    job.into.slot = sun.slot
  }
  job.sun = sun ? job.into : undefined
  return queue
}

/**
 * One light's trace into layer `k` of `out`: over `rect` (the drawn image by default) into the layer's visibility, with a denoise `key` with the blockers'
 * distances beside it, the job queued at `queued` for the denoiser over the same `rect` (`sun`: the layer of the suns' mask its result is taken into). The jobs queued after it.
 */
function traceInto(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  settings: ShadowValues,
  rays: SceneRays,
  views: readonly GPUTextureView[],
  out: LocalMaskLayers,
  k: number,
  light: { rank: number; samples: number },
  rect: SelfShadowRect | undefined,
  queued: number,
  key: string | number | undefined,
  sun?: SunRayTraced,
) {
  run.rank = light.rank
  run.samples = light.samples
  run.output = out.storage
  run.hits = key !== undefined ? out.hits?.storage : undefined
  run.layerBase = k
  run.rect = rect
  const ran = (traced[k] = runRayTracedShadow(rt, encoder, settings, rays, run, views))
  run.output = run.hits = run.rect = undefined as never
  if (!ran || key === undefined) return queued
  queueDenoise(queued, key, light.rank, rect, out.layers[k]!, out.hits!.layers[k]!, sun)
  return queued + 1
}

/** Whether a light of `jobs` is denoised. */
function anyDenoised(jobs: readonly LocalRayTraced[]) {
  for (let k = 0; k < jobs.length; k++) if (jobs[k]!.denoise !== undefined) return true
  return false
}

/**
 * THE RAY TRACED SHADOW OF LOCAL LIGHTS: for each of `jobs` the kernel (`runRayTracedShadow`) casts its rays over the light's own `rect`, or `scissor` (first column and row, one past the
 * last; the drawn image by default) into a layer of the lights' texture; a light that is denoised (`denoise`) is traced with its blocker distances and denoised over the same scissor, its screen rect
 * (`encodeShadowDenoise`). The layer is taken into the light's mask by the minimum over the scissor, as the square root the masks keep. Every other shadow of the light stands.
 */
export function encodeLocalRayTraced(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  settings: ShadowValues,
  rays: SceneRays,
  canDenoise: boolean,
  jobs: readonly LocalRayTraced[],
  views: readonly GPUTextureView[],
  scissor?: SelfShadowRect,
) {
  const { device } = rt.gpu
  if (!device) return
  if (!jobs.length) return
  whole[2] = rt.gpu.targetSize[0]
  whole[3] = rt.gpu.targetSize[1]
  const drawn = scissor ?? whole
  const out = merger.layersFor(
    rt.gpu,
    device,
    rt.gpu.allocatedSize,
    jobs.length,
    canDenoise && anyDenoised(jobs),
    rt.run.frame,
  )
  let queued = 0
  for (let k = 0; k < jobs.length; k++) {
    const job = jobs[k]!
    const key = canDenoise ? job.denoise : undefined
    const rect = job.rect ?? drawn
    queued = traceInto(rt, encoder, settings, rays, views, out, k, job, rect, queued, key)
  }
  encodeShadowDenoise(rt, encoder, cam, settings, queue, queued)
  letGoQueue(queued)
  for (let k = 0; k < jobs.length; k++) {
    const job = jobs[k]!
    if (traced[k])
      merger.merge(device, encoder, job.format, job.target, out.layers[k]!, job.rect ?? drawn)
  }
}

/** The suns' ray traced shadow that is denoised: traced whole into scratch layers, denoised, and taken into their layers of the suns' mask by the minimum. */
export function encodeSunRayTraced(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  settings: ShadowValues,
  rays: SceneRays,
  suns: readonly SunRayTraced[],
  views: readonly GPUTextureView[],
) {
  const { device } = rt.gpu
  if (!device) return
  if (!suns.length) return
  const out = merger.layersFor(
    rt.gpu,
    device,
    rt.gpu.allocatedSize,
    suns.length,
    true,
    rt.run.frame,
  )
  let queued = 0
  for (let k = 0; k < suns.length; k++) {
    const sun = suns[k]!
    const { key } = sun
    queued = traceInto(rt, encoder, settings, rays, views, out, k, sun, undefined, queued, key, sun)
  }
  // The suns come here only where the denoiser can run (`canDenoise`), so each traced layer is denoised and taken into the mask: no second trace.
  encodeShadowDenoise(rt, encoder, cam, settings, queue, queued)
  letGoQueue(queued)
}
