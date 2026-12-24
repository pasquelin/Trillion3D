import type { BounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import { probeQueueShapeOf } from '../../../../../sdk-core/src/bounce/contracts.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { BOUNCE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { SurfaceHitReads } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { CacheHitShading } from '../cache/cacheHitShaded.ts'
import type { ProbeCache } from '../cache/probeCache.ts'
import type { BouncePool, PoolWork } from '../pool/pool.ts'
import type { MarkSurface } from '../../../lighting/bounce/pool/marks.ts'
import type { createBounceUniform } from '../../../lighting/bounce/uniform.ts'
import type { PlacementBoxes } from '../../../geometry/dag/placement/placementBoxes.ts'
import type { SkyLightReadSet } from '../../sky/read/engine.ts'

/** What the probes read of the scene's placements (`geometry/dag/placement/placementBoxes.ts`, through the selection): their extent, the
 *  levels first centred on it, and the moves that restart the series. The rays march the world field, or are cast through the
 *  scene's triangles where the image has the scene trace. */
export type ProbeScene = {
  boxes(): PlacementBoxes
}

/** What the encoding of an image works with: the levels, the pool, the levels' uniform and the probe cache. */
export type ProbeParts = {
  cascades: BounceCascades
  pool: BouncePool
  uniform: ReturnType<typeof createBounceUniform>
  /** The probe cache: the maps of the probes queued, made after the pass (`../cache/probeCache.ts`). */
  cache: ProbeCache
}

/** The bounce pass of an image: the pool's work — the cells it reads marked, the probes given and taken back, the ones to trace chosen
 *  and the queue and the table written. The probes queued are the GPU's to count: every dispatch over them takes the arguments the pool wrote.
 *  Returns the block of probes the queue is laid in, and whether the pass is a full update. */
function encodePass(
  parts: ProbeParts,
  encoder: GPUCommandEncoder,
  surface: MarkSurface | undefined,
  work: PoolWork,
  atlasDownsample: number,
) {
  const { pool, cascades } = parts
  const full = pool.full
  const queue = probeQueueShapeOf(work.probesPerFrame, atlasDownsample, full, cascades.probes)
  work.queueProbes = queue.probes
  pool.clear(encoder)
  pool.markTranslucent(encoder, work.translucent, surface)
  const pass = encoder.beginComputePass({ label: BOUNCE_PASS })
  pool.dispatch(pass, work, surface)
  pass.end()
  pool.copy(encoder)
  return { ...queue, full }
}

/** A pool's work before the first image fills it. */
function newWork(): PoolWork {
  return {
    probesPerFrame: 0,
    queueProbes: 0,
    keepFrames: 0,
    markDownsample: 1,
    interpolateDownsample: 1,
    downsampleSq: 0,
    supersampleSq: 0,
    translucent: undefined,
  }
}

/** The pool's work of an image, from the probe cache's settings. */
function fillWork(work: PoolWork, cache: ViewProbeSettings['cache']) {
  work.probesPerFrame = cache.budget
  work.keepFrames = cache.framesToKeepProbes
  work.markDownsample = cache.markDownsample
  work.interpolateDownsample = cache.interpolateDownsample
  work.downsampleSq = cache.downsampleSq
  work.supersampleSq = cache.supersampleSq
  work.translucent = cache.translucentMark
}

/** The parameters of image `frame` from the settings `now`: the pool's work, and the levels' uniform — the image, its noise phase
 *  (`phase`'s, or `frame` where none is named), the viewpoint, the rays' reach, the cache's least trace, the pre-exposure and, under
 *  an orthographic view, the direction it looks along (`forward`). */
function writeImageParams(
  parts: ProbeParts,
  work: PoolWork,
  now: ViewProbeSettings,
  frame: number,
  phase: (() => number) | undefined,
  viewpoint: ArrayLike<number>,
  preExposure: number,
  forward: ArrayLike<number> | undefined,
) {
  fillWork(work, now.cache)
  parts.uniform.write(
    frame,
    phase ? phase() : frame,
    viewpoint,
    now.values.viewProbeMaxTraceDistance,
    now.cache.minTraceScale,
    preExposure,
    forward,
  )
}

/** What the probe cache reads of the image besides the probes' queue: the lights, the sky light, the surface atlas's reads, the eye, the scene's rays and the pre-exposure. */
interface QueuedInputs {
  lights: GPUBuffer
  sky: SkyLightReadSet
  reads: SurfaceHitReads
  eye: ArrayLike<number>
  rays: SceneRays | undefined
  hit: CacheHitShading | null | undefined
  preExposure: number
}

/** Encodes the pass of an image of probes and hands its queue to the probe cache; nothing while the cache is frozen or the image cannot decide the hit shading (it keeps its probes and its maps as they are).
 *  Asked for in full, every image gives every probe back. */
function queueImage(
  parts: ProbeParts,
  now: ViewProbeSettings,
  work: ReturnType<typeof newWork>,
  encoder: GPUCommandEncoder,
  surface: MarkSurface | undefined,
  inputs: QueuedInputs,
) {
  parts.pool.freeze(!now.values.viewProbeCacheUpdate)
  if (!now.values.viewProbeCacheUpdate) return
  // No information on the hit shading while the last decided image wanted it: the cache is left as it is, like a frozen one (no pool stamps, no clear, no discard), the update waits for the next image.
  if (parts.cache.undecided(now, inputs.hit)) return
  if (now.values.viewProbeCacheForceFullUpdate) {
    // The maps are sized for `now` before they are cleared (`queued` follows again, with nothing left to change).
    parts.cache.follow(now, inputs.preExposure, inputs.hit)
    parts.cache.clear(encoder)
    parts.pool.discard()
  }
  const queue = encodePass(parts, encoder, surface, work, now.cache.temporaryAtlasDownsample)
  parts.cache.queued(now, { args: parts.pool.args, ...inputs, queue })
}

/**
 * The encoding of an image of probes: its marks and a probe batch, whose maps the probe cache makes after, and what the series says
 * of itself. `frame` counts the images that encoded something, the clock of the pool.
 */
export function createProbeEncoder(
  parts: ProbeParts,
  lights: () => GPUBuffer,
  /** The view probes' settings, which the probe cache follows: read at each image. */
  settings: () => ViewProbeSettings,
  /** The image's noise phase, which the rays, the marks and the cache's dither turn on (`ProbeOptions.phase`): the pool's own image
   *  count where none is named. */
  phase?: () => number,
) {
  const { cascades, pool } = parts
  let frame = 0
  /** The work of the image in hand, refilled each image. */
  const work = newWork()
  return {
    /** The lights changed, or the placements, or the maps of the probe cache were made again: the series is open till every probe is
     *  traced since. */
    restart: pool.restart,
    /** What the traces read moved with no restart said: the next pass traces every probe again (`pool.inputsMoved`). */
    inputsMoved: pool.inputsMoved,
    /** The view drawn, told at each image: whether its eye moved, whether it turned (`pool.viewDrawn`). */
    viewDrawn: pool.viewDrawn,
    /** Whether a view waits for the open series (`pool.workingFor`). */
    workingFor: pool.workingFor,
    /** The maps of the probe cache were made again, or the lighting changed by a great deal: the next pass is a full update (`pool.discard`). */
    discard: pool.discard,
    /** The series is open: a probe holding nothing or that still owes a trace, a change not encoded, or statistics still to come back. */
    get working() {
      return pool.working
    },
    /** The levels re-centred on the image's viewpoint, before anything reads them this image. */
    follow(viewpoint: ArrayLike<number>) {
      cascades.follow(viewpoint)
    },
    /** Encodes an image's marks (`surface`: what it drew) and a probe batch, whose maps the probe cache traces through the world field — or, where the image made the scene trace (`rays`), through the scene's triangles —, its hits reading the
     *  surface atlas (`reads`), those that leave the scene reaching the sky light (`sky`), the light kept under the pre-exposure
     *  `preExposure` (`storedLightExposureOf`). Under an orthographic view, `forward` is the
     *  direction it looks along, which a probe's distance to the camera is measured along (`cameraDistanceSq`). `hit` is what lighting the hits of the rays where they stand needs of the image
     *  (`bounceHitShadingFollowOf`): `null` where the settings do not ask it, `undefined` where the image could not decide. */
    encode(
      encoder: GPUCommandEncoder,
      viewpoint: ArrayLike<number>,
      sky: SkyLightReadSet,
      reads: SurfaceHitReads,
      preExposure: number,
      surface?: MarkSurface,
      rays?: SceneRays,
      forward?: ArrayLike<number>,
      hit?: CacheHitShading | null,
    ) {
      const now = settings()
      frame++
      writeImageParams(parts, work, now, frame, phase, viewpoint, preExposure, forward)
      queueImage(parts, now, work, encoder, surface, {
        lights: lights(),
        sky,
        reads,
        eye: viewpoint,
        rays,
        hit,
        preExposure,
      })
    },
  }
}
