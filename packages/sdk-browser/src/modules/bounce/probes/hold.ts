import type { BounceShape } from '../../../../../sdk-core/src/bounce/contracts.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { NO_PLACEMENT_BOXES } from '../../../geometry/dag/placement/placementBoxes.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { bounceHitShadingFollowOf } from '../../../frame/render/bounceHitShading.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { storedLightExposureOf } from '../../../post/exposure/frame.ts'
import type { SurfaceHitReads } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { MarkSurface } from '../../../lighting/bounce/pool/marks.ts'
import { createGpuBounceProbes, type GpuBounceProbes, type ProbeOptions } from './probes.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { lightingPhase } from '../../../lighting/surfaceAtlas/lighting/phase.ts'

/** The images a cache of probes, or a volume, that is no longer wanted keeps what it made before it gives it back (a camera that is
 *  not a perspective for a moment, a setting turned off and on). */
export const KEEP_IMAGES = 8

/**
 * A probe cache of its own beside the world's (the diffuse grid's, the translucent light volume's), kept between two images: its
 * probes, made off the frame for the shape `key` names, given back after `KEEP_IMAGES` images it was not wanted.
 */
export interface ProbeHold {
  probes: GpuBounceProbes | undefined
  /** The shape the probes are made, or being made, for. */
  key: string | undefined
  /** The making asked last, under way or done; none once the cache is given back, or once that
   *  making failed: only its probes are kept (`startHeldProbes`). */
  making?: object
  /** The images since the cache was last wanted. */
  idle: number
  shape: BounceShape | undefined
  shapeKey: string | undefined
  settings: ViewProbeSettings | undefined
  /** What the pool is marked from. */
  readonly surface: MarkSurface
}

/** What a cache's probes read and follow in an image. */
export interface ProbeFrame {
  reads: SurfaceHitReads
  rays: SceneRays | undefined
  viewpoint: ArrayLike<number>
  forward: ArrayLike<number> | undefined
}

/** An image without the cache: true once it has been unwanted `KEEP_IMAGES` images, when the caller gives it back. */
export const idleExpired = (hold: { idle: number }) => ++hold.idle >= KEEP_IMAGES

/** What becomes of a making of a held cache's probes (`settleMaking`): kept, given back, failed. */
interface MakingEnds<P> {
  kept(probes: P): void
  given(): void
  failed(error: unknown): void
}

/** @internal The probes `making` makes for `hold`, which asks it last from now: kept (`kept`) while
 *  it is still the making `hold` asked last and `current` holds, else disposed and given back
 *  (`given`) — a making the cache dropped, or outrun by one asked after it, is never kept beside
 *  it; a failure given back, and, while it is the last asked, forgotten (`hold.making` none) and
 *  said (`failed`); a throw of `kept`
 *  said, what it kept left as it is. */
export function settleMaking<P extends { dispose(): void }>(
  hold: { making?: object },
  making: Promise<P>,
  current: () => boolean,
  ends: MakingEnds<NoInfer<P>>,
) {
  const token = {}
  hold.making = token
  void making.then(
    (probes) => {
      if (hold.making !== token || !current()) {
        // Given back whatever its dispose threw (said as the page's error, never as the cache's).
        try {
          probes.dispose()
        } finally {
          ends.given()
        }
        return
      }
      // What keeping them threw is said, never taken for a failed making: what was kept stays.
      try {
        ends.kept(probes)
      } catch (error) {
        ends.failed(error)
      }
    },
    (error: unknown) => {
      ends.given()
      if (hold.making !== token) return
      // Forgotten: the cache asks no making any more, which what waits for one reads (`askDiffuseGrid`).
      hold.making = undefined
      ends.failed(error)
    },
  )
}

/** The probes of the shape `key` made, off the frame, the levels first centred on the origin: kept
 *  (`made`) while this making is the last `hold` asked on that device (`settleMaking`), else given
 *  back with `given`; a failure said as `failure`. */
export function startHeldProbes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  hold: ProbeHold,
  key: string,
  options: ProbeOptions,
  failure: string,
  made: (probes: GpuBounceProbes) => void = (probes) => void (hold.probes = probes),
  given: () => void = () => undefined,
) {
  hold.key = key
  const making = createGpuBounceProbes(
    device,
    [0, 0, 0, 0, 0, 0],
    { boxes: () => NO_PLACEMENT_BOXES },
    () => rt.lights.buffer!,
    () => hold.settings!,
    {
      shape: hold.shape,
      phase: () => lightingPhase(rt),
      ordered: !!rt.context.reference,
      ...options,
    },
  )
  settleMaking(hold, making, () => rt.gpu.device === device, {
    kept(probes) {
      made(probes)
      rt.run.gate.resourcesChanged(CAUSE.bounceProbes)
    },
    given,
    failed: (error) => rt.diag.diagnosticFailure(failure, error),
  })
}

/** The levels of a held cache set round the eye and its maps made for the image's settings, no pass of them encoded. */
export const trackHeldProbes = (
  rt: WebgpuPagesRuntime,
  probes: GpuBounceProbes,
  frame: Pick<ProbeFrame, 'viewpoint'>,
) => probes.track(frame.viewpoint, storedLightExposureOf(rt), bounceHitShadingFollowOf(rt))

/** The probe pass of a held cache in this image: a great change of the lighting (`bounce.historyLost`) discards what it holds, its
 *  levels follow the eye, the cells its surface marks take probes. */
export function encodeHeldProbes(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  probes: GpuBounceProbes,
  surface: MarkSurface,
  frame: ProbeFrame,
) {
  if (rt.bounce.historyLost) probes.discard()
  trackHeldProbes(rt, probes, frame)
  probes.encode(
    encoder,
    frame.viewpoint,
    skyLightReadOf(rt),
    frame.reads,
    storedLightExposureOf(rt),
    surface,
    frame.rays,
    frame.forward,
    bounceHitShadingFollowOf(rt),
  )
}
