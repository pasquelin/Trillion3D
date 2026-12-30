import { newProbeInputs, type ProbeInputs } from './probeInputs.ts'
import type { BounceFrameMetrics } from '../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { MarkSurface } from '../../../lighting/bounce/pool/marks.ts'
import type { GpuBounceProbes, ViewProbeStage } from '../../../modules/bounce/engine.ts'
import type { ViewProbeStore } from '../../../lighting/bounce/screen/store.ts'
import type { ViewProbeSettingsReader } from '../../../lighting/bounce/screen/settingsReader.ts'
import type { SurfaceHitReads } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { DiffuseGridHold } from '../../../lighting/bounce/diffuseGridHold.ts'
import type { TranslucencyCacheHold } from '../../../lighting/translucentBounce/cacheHold.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { bounceRuns } from '../../../modules/bounce/world/engine.ts'
import { frameRecord } from '../../frameRecord.ts'

/** What the image's probe pass is encoded with, taken when the image's lights are encoded: the lights lit, what the rays' hits read,
 *  the scene trace the rays may be cast through (none where the image made none) and what the image drew. */
export interface QueuedBounce {
  reads: SurfaceHitReads
  rays: SceneRays | undefined
  surface: MarkSurface | undefined
}

/**
 * State of bouncing light: the probe pool and its probe cache, what the host asked of it, and what the last image
 * actually did. Nothing is allocated per image.
 */
export interface WebgpuBounceState {
  probes: GpuBounceProbes | undefined
  /** The probe cache of the translucent light volume's own (`lighting/translucentBounce/cacheHold.ts`, its pass `modules/bounce/translucentBounce/cache.ts`), made where the volume reads one that is
   *  not the world's. */
  translucency?: TranslucencyCacheHold
  /** The probe cache of the diffuse grid (`lighting/bounce/diffuseGridHold.ts`, its pass `modules/bounce/diffuseGrid/cache.ts`), made where the indirect light is gathered by the field. */
  diffuseGrid?: DiffuseGridHold
  /** The view probes of the views, made at the first image that casts them
   *  (`modules/bounce/viewProbes/frame.ts`). */
  screen?: ViewProbeStore
  /** The reader of the view probes' settings, made at their first read (`lighting/bounce/viewProbes/settingsOf.ts`): the store reads
   *  through it, and a read of the settings alone makes no store. */
  screenSettings?: ViewProbeSettingsReader
  /** A stage a pass of the frame adds to the view probes' pass, set again at each image by the pass that brings it (the hair strands'
   *  environment light, `modules/hair/environment.ts`): none else. */
  stage?: ViewProbeStage
  /** In-flight making of the probes; it is launched only once, at the first light. */
  pending: Promise<unknown> | undefined
  /** What the host asked (the `bounce` switch, `setWebgpuBounce`). */
  asked: boolean
  /** Whether the bounce module was started after this session's preparation read it off, or after
   *  its stop gave back what the bounce held (`releaseBounce`), or its code had not arrived as the
   *  preparation ended (`followBounceCode`), or a rig came to be owed after the first image with none
   *  in place (`wakeForRig`), and its code has not yet rigged the probes it owes: the image is then the module off's (`wanted` false), no frame held, until the
   *  code's ask finds them made, refused or owed none (`wakeBounce`) and tells it once. */
  waking: boolean
  /** The session's word on the bounce, read by every image: what the host asked (`asked`), while the
   *  bounce module runs (`bounceRuns`, the world's word read live), is not waking for its code
   *  (`waking`) and its probes were not refused (`reason` with none rigged: a bounce that will not
   *  come — the device refused the rig, or the code's round was refused, until a later round's code
   *  arrives and forgets it, `askBounce`). Off, the image is the one `bounce: false` draws — the sky occlusion, the ambient
   *  occlusion and the traced sky light drawn as without the bounce. */
  readonly wanted: boolean
  /** The GPU duration of the bounce stage in the last timed image, in milliseconds: a measure, nothing
   *  steers by it; null until one was timed. */
  passMs: number | null
  /** Why bounce does not exist, when it does not. */
  reason: string | null
  /** The light's transport as already seen, the store's revision plus the sky light's (`skyEpoch`): a change restarts convergence. */
  lightEpoch: number
  /** The light patterns' atlas as the bounce's lights read it (`lightPatternRevision`) already seen: a change restarts it too. */
  lightPatterns: number
  /** The surface atlas's switch as already seen (`surfaceAtlasOn`): a turn restarts it too. */
  surfaceAtlasOn: boolean
  /** The surface atlas's light ends as already seen (`SurfaceLightingState.lightSettled`): the pages the rays read took their
   *  final light after the probes traced them — an emitter's page captured late, a lamp's light still reaching it —, which
   *  restarts them too. */
  atlasSettled: number
  /** What the probes trace as the last image left it (`../../render/probeInputs.ts`): a move the pools are told of. */
  inputs: ProbeInputs
  /** How many times the sky light's own light changed, its colour or its cube, which no light table holds (`restartOnLightChange`). */
  skyEpoch: number
  /** Scene revision the probes last followed the placements at, -1 before any
   *  (`../../prepare/bounce.ts`, `syncBouncePlacements`). */
  sceneEpoch: number
  /** Probes queued by the last image; zero when nothing was encoded. */
  probesUpdated: number
  /** The greatest channel of the colour of the sun the bounce follows (the first directional light that gives indirect light) and of the
   *  sky light, as the last image held them, zero for none (`../../prepare/globalLighting.ts`, `followGlobalLighting`). */
  sunColour: number
  skyColour: number
  /** Whether this image saw a big change of the lighting that the bounce follows at once: the view probes read no history in it
   *  (`../../prepare/globalLighting.ts`, `followGlobalLighting`; refilled each image). */
  historyLost: boolean
  /** Whether the next image that bounces starts the light again, whatever the sun and the sky did (`restartLight`). */
  anew: boolean
  /** What the probe pass this image holds back until its view probes are placed is encoded with (`../../render/encodeLights.ts`,
   *  `encodeBounce`, `encodeQueuedBounce`); none once encoded, or where the image casts no view probe. */
  queued?: QueuedBounce
  firstFrameLogged: boolean
  /** What the frame's metrics last published of the bounce (`bounceState`): made anew only where a
   *  value moved, never rewritten, so a result a caller holds stays its own. */
  metrics?: BounceFrameMetrics
}

/** What a read of the bounce's metrics takes in, written in place: compared with the record last
 *  published, and copied into a new one only where a value moved; let go at a session's close. */
const read: BounceFrameMetrics = frameRecord({
  rigged: false,
  loading: false,
  unavailable: null,
  probes: null,
  liveProbes: null,
  unfilledProbes: null,
  refusedMarks: null,
  marksRead: null,
  cellsMarked: null,
  probesUpdated: 0,
  passMs: null,
  converged: null,
  placements: null,
  screen: undefined,
})

/** Whether the bounce's metrics `a` and `b` say the same. */
const sameBounce = (a: BounceFrameMetrics, b: BounceFrameMetrics) =>
  a.rigged === b.rigged &&
  a.loading === b.loading &&
  a.unavailable === b.unavailable &&
  a.probes === b.probes &&
  a.liveProbes === b.liveProbes &&
  a.unfilledProbes === b.unfilledProbes &&
  a.refusedMarks === b.refusedMarks &&
  a.marksRead === b.marksRead &&
  a.cellsMarked === b.cellsMarked &&
  a.probesUpdated === b.probesUpdated &&
  a.passMs === b.passMs &&
  a.converged === b.converged &&
  a.placements === b.placements &&
  a.screen === b.screen

/**
 * Bounce state, as the image diagnostics, the frame's metrics and the per-stage profile publish it:
 * the CPU's counts of the image just drawn — the probes alive and the marks, the probes queued,
 * whether the series is closed, the view probes'. The record last published
 * (`WebgpuBounceState.metrics`) while nothing moved, so a read at rest makes none; a new one where a
 * value did, the one a caller holds never rewritten.
 */
export function bounceState(bounce: WebgpuBounceState): BounceFrameMetrics {
  const probes = bounce.probes
  read.rigged = !!probes
  read.loading = !probes && !!bounce.pending && !bounce.reason
  read.unavailable = bounce.reason
  read.probes = probes?.cascades.probes ?? null
  read.liveProbes = probes ? probes.stats.live : null
  // Probes alive that still hold nothing: zero says the light the image reads is filled.
  read.unfilledProbes = probes ? probes.stats.unfilled : null
  read.refusedMarks = probes ? probes.stats.refused : null
  read.marksRead = probes ? probes.stats.reads : null
  read.cellsMarked = probes ? probes.stats.marked : null
  read.probesUpdated = bounce.probesUpdated
  read.passMs = probes ? bounce.passMs : null
  read.converged = probes ? !probes.working : null
  // What the placements held at the last sync of the probes with them.
  read.placements = probes?.placements() ?? null
  read.screen = bounce.screen?.metrics
  const last = bounce.metrics
  return last && sameBounce(last, read) ? last : (bounce.metrics = { ...read })
}

/** The bounce as the host and the bounce module's word ask it of the session of `rt`, its code's
 *  readiness aside (`WebgpuBounceState.waking`): what the probes are rigged by and the row of the
 *  pass slots fetches the code for. Allocation-free. */
export const bounceAsked = (rt: {
  bounce: Pick<WebgpuBounceState, 'asked'>
  context: Pick<EngineContext, 'bounceGate'>
}) => rt.bounce.asked && bounceRuns(rt.context)

/** The bounce state of the session of `context`, the host's word `asked`: a session opened while
 *  the bounce module is off wakes for its code once the module starts (`waking`), as after a stop;
 *  one opened while it runs bounces from its first image, its preparation having fetched the code. */
export function createWebgpuBounceState(
  asked: boolean,
  context: Pick<EngineContext, 'bounceGate'>,
): WebgpuBounceState {
  return {
    probes: undefined,
    pending: undefined,
    asked,
    waking: !bounceRuns(context),
    get wanted() {
      return this.asked && !this.waking && !(this.reason && !this.probes) && bounceRuns(context)
    },
    passMs: null,
    reason: null,
    lightEpoch: 0,
    lightPatterns: -1,
    surfaceAtlasOn: true,
    atlasSettled: 0,
    inputs: newProbeInputs(),
    skyEpoch: 0,
    sceneEpoch: -1,
    probesUpdated: 0,
    sunColour: 0,
    skyColour: 0,
    historyLost: false,
    anew: false,
    firstFrameLogged: false,
  }
}
