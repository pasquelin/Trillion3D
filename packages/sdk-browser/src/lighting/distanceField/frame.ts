import { clamp } from '../../../../math/src/scalar/reals.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import type { GlobalDistanceFieldSettings } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import {
  resolveSetting,
  resolveSettingsInto,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { readScreenProbeSetting } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../sdk-core/src/contracts/cutOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { imageTimeMs } from '../../materials/graph/clocks.ts'
import {
  occlusionDistances,
  sizeForTraces,
} from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import type { SkyLightPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { createReflectionSettingsReader } from '../reflections/settings.ts'
import { reflectionsTraceReady } from '../../modules/reflections/engine.ts'
import { createSkyOcclusionState, releaseSkyOcclusion, type SkyOcclusionState } from './ao/state.ts'
import {
  createDistanceFieldScene,
  DEFAULT_OCCLUSION_DISTANCE,
  type DistanceFieldScene,
} from './scene.ts'
import { createRuntimeFields, type RuntimeFields } from './runtime/runtimeFields.ts'
import {
  createImagePace,
  createVoxelKernel,
  imageShareMs,
  startVoxelKernel,
} from './runtime/voxelKernel.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import { streamingStagesOf } from './streaming.ts'
import { fieldTasks } from '../../geometry/work/host.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * THE DISTANCE FIELDS IN THE FRAME. A session whose cache carries the meshes' distance fields
 * (`EngineContext.distanceFields`) makes the scene of them at its first image, and each image of
 * the main view brings it level with the cut's roots — read as they are, never changed — and
 * encodes its passes (`scene.ts`); once the image's encoder is submitted the readbacks it started
 * map (`distanceFieldsSubmitted`). A session whose cache carries none pays nothing, and a view
 * drawn aside updates nothing: the field follows the main camera. The camera's position is taken
 * to the field's unit, the centimetre. The global field is given the occlusion distance the fog's sky visibility and the
 * sky light's occlusion trace to: the sky light's where it is not static, else the scene's default.
 * The sky light's occlusion (`ao/runtime.ts`) keeps its state here too. With `runtimeMeshDistanceFields`, the meshes the world cut at
 * run time get a field built for them (`runtime/runtimeFields.ts`), and a session whose cache carries none is given the scene for them.
 */

/** What the frame keeps of the distance fields. */
export interface DistanceFieldFrameState {
  readonly scene: DistanceFieldScene
  readonly settings: GlobalDistanceFieldSettings
  /** Whether meshes cut at run time get fields built this image (`buildsRuntimeFields`). */
  buildsRuntime: boolean
  /** The reflections' settings of the context, which say whether rays are marched through the field. */
  readonly reflections: ReturnType<typeof createReflectionSettingsReader>
  /** The clock of the last image, milliseconds. */
  time: number
  /** The sky light the frame held at this image's update, none where it has none. */
  skyLight: SkyLightPart | undefined
  /** The sky light's distance-field occlusion (`encodeSkyOcclusion`). */
  readonly occlusion: SkyOcclusionState
  /** Whether the placement of a root moves: one function, not one an image. */
  readonly moving: (rank: number) => boolean
  /** The fields built for the meshes cut at run time, made the first time the setting asks for one. */
  runtime?: RuntimeFields
  /** Their builds' pace: a chunk an image, let go once the image is submitted (`distanceFieldsSubmitted`), of what the frame leaves free. */
  readonly pace: ReturnType<typeof createImagePace>
}

const origin: [number, number, number] = [0, 0, 0]

/** The longest step, seconds, one image's field update counts for: frames held on a compile or a grant draw nothing, so the wait before the next drawn image is not the scene's time
 *  (the reference counts the world's own delta, which a paused render does not stop: its state would depend on how long a compile took; a view's state here does not). */
const LONGEST_STEP = 0.1

/** @internal Seconds from `before` to `now` (ms), at most `LONGEST_STEP`. */
export const imageStep = (now: number, before: number) =>
  clamp((now - before) / 1000, 0, LONGEST_STEP)

/** @internal Whether a mesh cut at run time gets a field built: `runtimeMeshDistanceFields` is on and a pass traces the scene — the
 *  switch the reflections' scene stage and the screen probes' scene traces share (`screenProbeSceneTraces`) —: where nothing marches
 *  the fields, none is built for a mesh made by code. Read by name by `runtimeAsked.test.ts`. */
export const buildsRuntimeFields = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  !!resolveSetting(
    GLOBAL_DISTANCE_FIELD_RULES.runtimeMeshDistanceFields,
    rt.context.runtimeMeshDistanceFields,
  ) && !!readScreenProbeSetting(rt, 'screenProbeSceneTraces')

/** Whether meshes cut at run time get fields built (`buildsRuntimeFields`) and the cut holds one whose triangles are known (`Primitive.rayTracing`). */
function asksRuntimeFields(rt: Pick<WebgpuPagesRuntime, 'context' | 'layout'>) {
  if (!buildsRuntimeFields(rt)) return false
  // Read until the state exists, then no more: only while the fields are built and nothing runtime is in the cut yet.
  return rt.layout.selectionRoots.some((root) => root.runtime && root.rayTracing)
}

/** Whether the scene has distance fields: its cache carries the meshes' (`EngineContext.distanceFields`), or it holds a mesh cut at run time
 *  that gets one (`runtimeMeshDistanceFields`). The one question every reader of the fields asks before the scene is made, and the scene
 *  answers after. */
export const hasDistanceFields = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'layout' | 'distanceFields'>,
) => !!rt.context.distanceFields?.length || !!rt.distanceFields || asksRuntimeFields(rt)

/**
 * The distance fields' programs started on `device` with what no frame waits for (`startProgramsAhead`), where the session's scene
 * will be one of fields: its cache carries the meshes' fields (`EngineContext.distanceFields`), or a mesh made at run time gets one
 * built (`buildsRuntimeFields`) — the options say it, whatever the cut holds now: a world given its first mesh after its first image
 * makes its scene then. The global field's passes and the meshes' streaming over the scene's group (`globalPipelinesOf`,
 * `streamingStagesOf`), the object grid's stage where the session's surface cache, the grid's reader, holds cards (`holdsCards`,
 * `GlobalPipelines.wantObjectGrid`: a field that lands after the first image has its grid read at once), and the kernel that builds
 * a run-time mesh's field (`startVoxelKernel`), each once a device: the image that makes the scene, or composites its first
 * placement, finds them made, none asked after the first image. A call that finds them made allocates nothing.
 */
export function startDistanceFieldPrograms(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  holdsCards: (rt: WebgpuPagesRuntime) => boolean,
) {
  const runtime = buildsRuntimeFields(rt)
  if (!runtime && !rt.context.distanceFields?.length) return
  const pipelines = globalPipelinesOf(device)
  streamingStagesOf(device, pipelines.layouts.scene)
  if (holdsCards(rt)) pipelines.wantObjectGrid()
  if (runtime) startVoxelKernel(device)
}

/** The state of `rt`, made at the first image of a session whose cache has distance fields, or that holds a mesh cut at run time that asks for one. */
function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.distanceFields) return rt.distanceFields
  if (!hasDistanceFields(rt)) return undefined
  const fields = rt.context.distanceFields
  const state: DistanceFieldFrameState = {
    scene: createDistanceFieldScene(device, fields ?? [], rt.run.gate, (root) =>
      state.buildsRuntime
        ? (state.runtime ??= createRuntimeFields(
            (signal) => createVoxelKernel(device, state.pace, signal),
            fieldTasks,
            (error) => rt.diag.diagnosticFailure('runtime-distance-field', error),
            // A field built is a resource landed: a held view is drawn again to place it, and
            // the histories that trace it follow it from that image (`imagesSinceChange`).
            () => rt.run.gate.resourcesChanged(CAUSE.distanceFieldBuilt),
            // Where a build's time went, told once it ended: a diagnostic record, nothing an image.
            (record) =>
              rt.diag.engineDiagnostic('runtime-distance-field-build', 'A run-time field built', {
                ...record,
              }),
          )).fieldOf(root)
        : undefined,
    ),
    settings: {} as GlobalDistanceFieldSettings,
    buildsRuntime: false,
    // Read as the views' reflections read them: the march through the field asked once the session
    // holds the trace's code and kernels.
    reflections: createReflectionSettingsReader(() => reflectionsTraceReady(rt)),
    time: imageTimeMs(rt),
    skyLight: undefined,
    occlusion: createSkyOcclusionState(rt.run.gate),
    moving: (rank) => rt.lights.mobility.moves(rank),
    pace: createImagePace(() =>
      imageShareMs(
        rt.views.main.scale.refreshMs,
        rt.views.main.scale.rules.dynamicResolutionHeadroomPercent,
        rt.context.worldImageClock === true,
      ),
    ),
  }
  return (rt.distanceFields = state)
}

/** Encodes the distance fields' update for this image on `encoder`; `part` is the sky light the frame holds, if any.
 *  Returns whether the global field was composited whole, a fill the image's cut ends its part
 *  after (`../../frame/render/imageCut.ts`). */
export function encodeDistanceFields(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  part: SkyLightPart | undefined,
) {
  if (rt.views.active !== rt.views.main) return false
  const state = stateOf(rt, device)
  if (!state) return false
  const now = imageTimeMs(rt)
  const delta = imageStep(now, state.time)
  state.time = now
  resolveSettingsInto(GLOBAL_DISTANCE_FIELD_RULES, rt.context, state.settings)
  state.buildsRuntime = buildsRuntimeFields(rt)
  // Rays marched through the field (the reflections' scene stage, and the passes that read the surface cache: the
  // cache's own lighting, the probes' traces) ask it the sizes of a march, and its pages flagged; a pass that reads
  // the surface cache asks for the object grid beside it (`demandSurfaceCache`, set by the last image, reset by the
  // cache's own encode that follows this one).
  const demanded = !!rt.surfaceCache?.demanded
  const traced = state.reflections(rt.context).marchesField || demanded
  if (traced) sizeForTraces(state.settings)
  state.skyLight = part
  state.scene.occlusionDistance = occlusionDistances(
    state.settings,
    part && part.light.mobility !== 'static'
      ? part.light.occlusionMaxDistance
      : DEFAULT_OCCLUSION_DISTANCE,
  ).global
  for (let k = 0; k < 3; k++) origin[k] = cam.eye[k] * DISTANCE_FIELD_UNITS_PER_METRE
  return state.scene.update(
    encoder,
    {
      roots: rt.layout.selectionRoots,
      ranksEpoch: rt.layout.ranksEpoch,
      world: rt.run.gpuSelection?.world,
      moving: state.moving,
      // A placement cut at run time is read again when a field was built for one, or the setting changed.
      epoch: (state.runtime?.version ?? 0) * 2 + Number(state.buildsRuntime),
      revision: rootsRevision(),
      writtenRank,
      origin,
      // The objects' draw distances at the view's scale, an instance's while their cull is on, as
      // the cut culls them.
      drawScale: viewDistanceFactor(rt),
      instanceDrawDistances: readCutSetting(rt, 'cutDrawDistanceCulling'),
      frame: rt.run.frame,
      delta,
      traced,
      grid: demanded,
    },
    state.settings,
  )
}

/** After the image's encoder was submitted: the readbacks the update started map, and a runtime
 *  field's build takes its chunk. The page statistics drawn over the image map theirs with the
 *  debug views' code (`../../modules/instruments/debugViewsCode.ts`). */
export function distanceFieldsSubmitted(rt: Pick<WebgpuPagesRuntime, 'distanceFields'>) {
  rt.distanceFields?.scene.submitted()
  rt.distanceFields?.pace.submitted()
}

/** Held once the runtime fields' builds take no step the last image let go — no half of one in the workers, and the one the device
 *  measures waits for an image's turn (`VoxelPace.turn`), or none is queued —, their plans, chunk and assemblies landed whatever the
 *  workers and the device took: a barrier's wait (`../../frame/render/flush.ts`), so a world flushed after each image builds a field in
 *  the same images, run after run (#1598). None while no build is queued. */
export function distanceFieldsSettled(rt: Pick<WebgpuPagesRuntime, 'distanceFields'>) {
  const state = rt.distanceFields
  if (!state?.runtime?.building) return undefined
  return state.runtime.settled(state.pace.asked)
}

/** Frees the distance fields of `rt`. */
export function disposeDistanceFields(rt: Pick<WebgpuPagesRuntime, 'distanceFields'>) {
  if (rt.distanceFields) releaseSkyOcclusion(rt.distanceFields.occlusion)
  rt.distanceFields?.runtime?.dispose()
  rt.distanceFields?.scene.dispose()
  rt.distanceFields = undefined
}
