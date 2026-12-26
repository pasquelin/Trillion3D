import { bindMeshFiles } from '../../lighting/meshLight.ts'
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import type { ComposeState } from '../../placement/compose/gpuComposeState.ts'
import type { RootWorlds } from '../../placement/roots/rootWorlds.ts'
import type { RootBoxesGpu } from '../../placement/roots/rootBoxes.ts'
import type { TreeLeavesGpu } from '../../placement/tree/treeLeaves.ts'
import type { GrowthInFlight } from '../../placement/growth/webgpuGrowth.ts'
import type { RayQueue } from '../../lighting/rays/rayQueue.ts'
import type { ViewOriginCast } from '../../physics/engine.ts'
import type { DistanceFieldFrameState } from '../../lighting/distanceField/frame.ts'
import type { RuntimeFieldsFrame } from '../../lighting/distanceField/runtime/sessionFields.ts'
import type { HairFrameState } from '../../modules/hair/engine.ts'
import type { SurfaceAtlasFrameState } from '../../lighting/surfaceAtlas/frame.ts'
import type { BakedLightVolumeFrameState } from '../../modules/bakedLight/engine.ts'
import { explorerSwitch } from '../../../../sdk-core/src/runtime/explorerSwitches.ts'
import { TAA_CAPABILITIES } from '../../post/taa/capability.ts'
import { BOUNCE_CAPABILITY } from '../prepare/bounce.ts'
import type { EngineCapabilities } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { SkyLightState } from '../render/skyLightState.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { followLateActors } from '../prepare/lateActors.ts'
import { createWebgpuPagesServices, type WebgpuPagesServices } from './services.ts'
import { createWebgpuDiagnostics } from '../../diagnostic/events/frameEvents.ts'
import { createWebgpuBlendState, type WebgpuBlendState } from '../../blend/state.ts'
import { createWebgpuPagesSetup, type WebgpuDiagnostics } from '../prepare/setup.ts'
import { createWebgpuPagesLayout, type WebgpuPagesLayout } from '../prepare/layout.ts'
import { createWebgpuGpuState, type WebgpuGpuState } from './state/gpu.ts'
import type { WebgpuVisState } from './state/vis.ts'
import { createWebgpuVisState } from './state/visState.ts'
import { createWebgpuLightState, type WebgpuLightState } from './state/lights.ts'
import { holdCasterRanks } from '../../lighting/shadows/casters/casterRanks.ts'
import { holdRanks } from '../../placement/ranks/rankMap.ts'
import { createWebgpuBounceState, type WebgpuBounceState } from './state/bounce.ts'
import { createWebgpuRunState } from './state/runState.ts'
import type { WebgpuRunState } from './state/run.ts'
import { createWebgpuCaptureState, type WebgpuCaptureState } from './state/capture.ts'
import { createWebgpuViews, type WebgpuViews } from './state/view.ts'
import { createScaleControl } from '../scale/scaleControl.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createWebgpuTimingState, type WebgpuTimingState } from './state/timing.ts'
import { isAsked } from '../../diagnostic/time/gpu/cadence.ts'
import { WEBGPU_STAGES } from '../../diagnostic/time/stage/passDeclaration.ts'
import type { WebgpuPagesSetup } from '../prepare/setup.ts'
import type { FeedbackAbState } from '../../diagnostic/experiments/feedback/feedbackAb.ts'
import type { VisPage } from '../../visibility/types.ts'
import type { PageLocations } from '../../geometry/selection/placements.ts'
import { createFrameBudget, type FrameClock } from '../../geometry/integration/frameBudget.ts'
import { createTimeRecord } from '../../diagnostic/time/record.ts'

export type RasterView = {
  pages: VisPage[]
  locations: PageLocations
  cam: EngineCamera
  size: [number, number]
  pixelRatio: number
  clearColor: number
}

/** The runtime before its services exist: what the service factory and the draw helpers are handed. */
export type WebgpuPagesCore = Omit<WebgpuPagesRuntime, 'services'>

/** The shared state of one WebGPU page-raster backend, handed to every module that implements a
 *  part of it. `setup` and `layout` change only as the session grows (`../io/memory.ts`, `../prepare/catalogueGrowth.ts`); the
 *  other groups do as they draw. */
export interface WebgpuPagesRuntime {
  context: EngineContext
  /** The session's one main-thread clock (`EngineContext.frameBudget`), which the rows, the texture
   *  tiles and the residency queue spend as stages of its frame; an engine no frame drives has none
   *  to share, and nothing bounds it: a clock of no ceiling. */
  clock: FrameClock
  /** Opt-in, same-session frame-target measurement; absent from production sessions. */
  feedbackAB?: FeedbackAbState
  /** What the frame keeps of the sky light, made when first asked (`skyLightStateOf`). */
  skyLight?: SkyLightState
  /** Aborted by `dispose`; `signal` is aborted by it or by the session's. */
  closer: AbortController
  signal: AbortSignal
  diag: WebgpuDiagnostics
  setup: WebgpuPagesSetup
  layout: WebgpuPagesLayout
  gpu: WebgpuGpuState
  vis: WebgpuVisState
  /** Contract lights, their per-tile lists and their shadow maps. */
  lights: WebgpuLightState
  /** Resident proxy and probe grid of bouncing light. */
  bounce: WebgpuBounceState
  run: WebgpuRunState
  capture: WebgpuCaptureState
  /** Every camera-bound field above belongs to `views.active`; `./state/viewSwitch.ts` switches. */
  views: WebgpuViews
  timing: WebgpuTimingState
  capabilities: EngineCapabilities
  blendState: WebgpuBlendState
  /** The nodes the host may write, listed by frame entry at a scene change only (`gateCore.ts`):
   *  built once, so an image hands over no new closure. */
  watchedSources: () => unknown[]
  /** Residency machinery, built once the state exists; it reads the runtime lazily. */
  services: WebgpuPagesServices
  /** Placements composed on the GPU under a moved parent (`../../placement/compose/gpuCompose.ts`). */
  compose?: ComposeState
  /** Every root's world in doubles on the GPU (`../../placement/roots/rootWorlds.ts`). */
  rootWorlds?: RootWorlds
  /** The root boxes pass and the tree's leaves on the GPU (`../../placement/roots/rootBoxes.ts`,
   *  `../../placement/tree/treeLeaves.ts`). */
  rootBoxes?: RootBoxesGpu
  treeLeaves?: TreeLeavesGpu
  /** The rows grown in place and the roots waiting to join the cut, until a cut holds them
   *  (`../../placement/growth/webgpuGrowth.ts`). */
  growth?: GrowthInFlight
  /** The world's cast of the view origin into its physics (`../../modules/shadows/pagedShadow/viewOrigin.ts`),
   *  set while its physics runs (`Engine.setViewOriginCast`). */
  viewOriginCast?: ViewOriginCast
  /** The rays cast at the engine, made at the first (`../../lighting/rays/rayQueue.ts`). */
  rays?: RayQueue
  /** The meshes' distance fields and the global field composited from them, made at the first image
   *  of a session whose cache carries any (`../../lighting/distanceField/frame.ts`). */
  distanceFields?: DistanceFieldFrameState
  /** The fields built for the meshes cut at run time and their builds' pace, made the first time one
   *  is asked: as the preparation starts for those the session opens on
   *  (`../../lighting/distanceField/runtime/sessionFields.ts`). */
  runtimeFields?: RuntimeFieldsFrame
  /** The hair strands of the cache on the GPU, made at the first image that draws them, while they
   *  are on: the scene's, never a view's (`../../modules/hair/frame.ts`; the view's are
   *  `gpu.hair`). */
  hair?: HairFrameState
  /** The surface atlas of the meshes' imprints — its atlas, its tables, its capture —, made at the first image that
   *  asks for it, of a session whose cache carries imprints (`../../lighting/surfaceAtlas/frame.ts`). */
  surfaceAtlas?: SurfaceAtlasFrameState
  /** The scene's baked light volume on the GPU, made once at the first image that reads it
   *  (`../../modules/bakedLight/frame.ts`). */
  bakedLightVolume?: BakedLightVolumeFrameState
}

/** What is withheld until served: a capability leaves the list as it is granted (`grantCapability`). */
const initialCapabilities = (): EngineCapabilities => ({
  unsupported: [
    'material extensions',
    'per-texture transforms, UV channels and sampler modes',
    'environment maps and light probes',
    'contract scene lights with shadow atlas',
    'physical VRAM instrumentation',
    BOUNCE_CAPABILITY,
    ...TAA_CAPABILITIES,
    'sun shadows beyond the last clipmap level',
    'direct WebGPU present',
  ],
})

/** The shadows' casters and the roots' offsets follow every compaction of the roots' ranks. */
function holdStateRanks(layout: WebgpuPagesLayout, lights: WebgpuLightState, vis: WebgpuVisState) {
  holdCasterRanks({ layout, lights })
  holdRanks(layout, 'rootOffsets', ({ roots }) => vis.rootOffsets.renumber(roots))
}

/** The frame's time and the render scale of `context`'s session. */
function frameTimingOf(context: EngineContext, layout: WebgpuPagesLayout, run: WebgpuRunState) {
  // The world's record of the frame's time, the session's own without a world: every CPU bound
  // window reads its rows.
  const timing = createWebgpuTimingState(
      explorerSwitch(context, 'stageProfile') ? WEBGPU_STAGES : undefined,
      () => layout.selectionRoots.length,
      (context.time ??= createTimeRecord()),
    ),
    // The engine's own fraction is guarded only where the world lives on the wall clock: a fixed
    // time step or a reference draws the same image whatever the device's times.
    scale = createScaleControl(
      context.renderScale,
      context.maxFrameRate,
      context.worldImageClock !== true,
    )
  // The last forced draw let go (`WebgpuTimingState.forced`), the noise's final image is drawn
  // once more, at its canonical phase (`beginNoiseImage`): the view is held on the image a session
  // never measured holds, never on the last forced one.
  timing.forced.follow(() => {
    if (!isAsked(timing.forced)) run.gate.hold.noise.final = false
  })
  return { timing, scale }
}

export function createWebgpuPagesRuntime(context: EngineContext): WebgpuPagesRuntime {
  const traceEnabled = !!context.onDiagnostic && context.diagnosticDetail !== 'summary'
  const closer = new AbortController()
  const signal = signalWith(closer.signal, context.signal)
  const diag = {
    ...createWebgpuDiagnostics(context.onDiagnostic, traceEnabled, signal),
    traceEnabled,
  }
  const setup = createWebgpuPagesSetup(context, diag)
  const gpu = createWebgpuGpuState(setup.viewport)
  // A page's slot is read on the cache, the truth, never mirrored (`../../geometry/cluster/pageState.ts`).
  const layout = createWebgpuPagesLayout(setup, (address) => gpu.cache?.slotWords(address) ?? -1)
  // The retained ranks' tables by page: the packed pages, then the root cover's records.
  setup.hostRanks.place(layout.packedPages, layout.recordOf, setup.bootstrap)
  const vis = createWebgpuVisState()
  const run = createWebgpuRunState(context.clearColor, context.why)
  const blendState = createWebgpuBlendState(context)
  const lights = createWebgpuLightState(context.sceneLights)
  holdStateRanks(layout, lights, vis)
  const capabilities = initialCapabilities()
  const { timing, scale } = frameTimingOf(context, layout, run)
  const core: WebgpuPagesCore = {
    context,
    clock: context.frameBudget ?? createFrameBudget(Infinity),
    skyLight: undefined,
    closer,
    signal,
    diag,
    setup,
    layout,
    gpu,
    vis,
    lights,
    bounce: createWebgpuBounceState(explorerSwitch(context, 'bounce'), context),
    run,
    capture: createWebgpuCaptureState(),
    views: createWebgpuViews({ run, gpu, vis, setup, timing }, scale),
    timing,
    capabilities,
    blendState,
    watchedSources: () => [
      ...layout.selectionRoots.map((root) => root.pages[0]),
      ...blendState.blendGpu,
    ],
  }
  const rt = { ...core, services: createWebgpuPagesServices(core) }
  bindMeshFiles(rt)
  followLateActors(rt)
  return rt
}
