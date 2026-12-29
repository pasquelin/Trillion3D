import { clamp } from '../../../../math/src/scalar/reals.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSettingsInto } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../sdk-core/src/contracts/cutOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { imageTimeMs } from '../../materials/graph/clocks.ts'
import { occlusionDistances, sizeForTraces } from '../../../../sdk-core/src/lighting/worldField.ts'
import type { SkyLightPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'
import { createSkyOcclusionState, releaseSkyOcclusion, type SkyOcclusionState } from './ao/state.ts'
import {
  createDistanceFieldScene,
  DEFAULT_OCCLUSION_DISTANCE,
  type DistanceFieldScene,
} from './scene.ts'
import { asksRuntimeFields, buildsRuntimeFields, runtimeFieldsOf } from './runtime/sessionFields.ts'
import { startVoxelKernel } from './runtime/voxelKernel.ts'
import type { EndedFields } from './objectTracker.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import { streamingStagesOf } from './streaming.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'

/**
 * THE DISTANCE FIELDS IN THE FRAME. A session whose cache carries the meshes' distance fields
 * (`EngineContext.distanceFields`) makes the scene of them at its first image, and each image of
 * the main view brings it level with the cut's roots — read as they are, never changed — and
 * encodes its passes (`scene.ts`); once the image's encoder is submitted the readbacks it started
 * map (`distanceFieldsSubmitted`). A session whose cache carries none pays nothing, and a view
 * drawn aside updates nothing: the field follows the main camera. The camera's position is taken
 * to the field's unit, the centimetre. The global field is given the occlusion distance the fog's sky visibility and the
 * sky light's occlusion trace to: the sky light's where it is not static, else the scene's default.
 * The sky light's occlusion (`ao/runtime.ts`) keeps its state here too. With `runtimeMeshFields`, the meshes the world cut at
 * run time get a field built for them — the session's run-time fields (`runtime/sessionFields.ts`), made before the scene where it
 * opens on such meshes —, and a session whose cache carries none is given the scene for them.
 */

/** What the frame keeps of the distance fields. */
export interface DistanceFieldFrameState {
  readonly scene: DistanceFieldScene
  readonly settings: WorldFieldSettings
  /** Whether meshes cut at run time get fields built this image (`buildsRuntimeFields`). */
  buildsRuntime: boolean
  /** The clock of the last image, milliseconds. */
  time: number
  /** The sky light the frame held at this image's update, none where it has none. */
  skyLight: SkyLightPart | undefined
  /** The sky light's field-sky occlusion (`encodeSkyOcclusion`). */
  readonly occlusion: SkyOcclusionState
  /** Whether the placement of a root moves: one function, not one an image. */
  readonly moving: (rank: number) => boolean
}

const origin: [number, number, number] = [0, 0, 0]
/** The sky light's occlusion distances, written over at each image (`occlusionDistances`). */
const distances = { object: 0, global: 0 }

/** The longest step, seconds, one image's field update counts for: frames held on a compile or a grant draw nothing, so the wait before the next drawn image is not the scene's time. */
const LONGEST_STEP = 0.1

/** @internal Seconds from `before` to `now` (ms), at most `LONGEST_STEP`. */
export const imageStep = (now: number, before: number) =>
  clamp((now - before) / 1000, 0, LONGEST_STEP)

/** Whether the scene has distance fields: its cache carries the meshes' (`EngineContext.distanceFields`), or it holds a mesh cut at run time
 *  that gets one (`runtimeMeshFields`). The one question every reader of the fields asks before the scene is made, and the scene
 *  answers after. */
export const hasDistanceFields = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'layout' | 'distanceFields'>,
) => !!rt.context.distanceFields?.length || !!rt.distanceFields || asksRuntimeFields(rt)

/**
 * The distance fields' programs started on `device` with what no frame waits for (`startProgramsAhead`), where the session's scene
 * will be one of fields: its cache carries the meshes' fields (`EngineContext.distanceFields`), or a mesh made at run time gets one
 * built (`buildsRuntimeFields`) — the options say it, whatever the cut holds now: a world given its first mesh after its first image
 * makes its scene then. The global field's passes and the meshes' streaming over the scene's group (`globalPipelinesOf`,
 * `streamingStagesOf`), the object grid's stage where the session's surface atlas, the grid's reader, holds imprints (`holdsImprints`,
 * `GlobalPipelines.wantObjectGrid`: a field that lands after the first image has its grid read at once), and the kernel that builds
 * a run-time mesh's field (`startVoxelKernel`), each once a device: the image that makes the scene, or composites its first
 * placement, finds them made, none asked after the first image. A call that finds them made allocates nothing.
 */
export function startDistanceFieldPrograms(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  holdsImprints: (rt: WebgpuPagesRuntime) => boolean,
) {
  const runtime = buildsRuntimeFields(rt)
  if (!runtime && !rt.context.distanceFields?.length) return
  const pipelines = globalPipelinesOf(device, !!rt.context.reference)
  streamingStagesOf(device, pipelines.layouts.scene)
  if (holdsImprints(rt)) pipelines.wantObjectGrid()
  if (runtime) startVoxelKernel(device)
}

/** The builds of the session's run-time fields as its scene follows them (`EndedFields`): none ended while none was asked. A
 *  field that lands places the placements of its tree alone (`../objectTracker.ts` `placeEnded`), where it read every root and
 *  placement again — on a world of some thousand trees and thousands of placements, one such read an image a field landed (#1606). */
function endedFieldsOf(rt: Pick<WebgpuPagesRuntime, 'runtimeFields'>): EndedFields {
  return {
    get version() {
      return rt.runtimeFields?.fields.version ?? 0
    },
    endedSince: (since) => rt.runtimeFields?.fields.endedSince(since),
    readTo: (version) => rt.runtimeFields?.fields.readTo(version),
  }
}

/** The state of `rt`, made at the first image of a session whose cache has distance fields, or that holds a mesh cut at run time that asks for one. */
function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.distanceFields) return rt.distanceFields
  if (!hasDistanceFields(rt)) return undefined
  const fields = rt.context.distanceFields
  const state: DistanceFieldFrameState = {
    scene: createDistanceFieldScene(
      device,
      fields ?? [],
      rt.run.gate,
      (root) =>
        state.buildsRuntime ? runtimeFieldsOf(rt, device).fields.fieldOf(root) : undefined,
      endedFieldsOf(rt),
      !!rt.context.reference,
    ),
    settings: {} as WorldFieldSettings,
    buildsRuntime: false,
    time: imageTimeMs(rt),
    skyLight: undefined,
    occlusion: createSkyOcclusionState(rt.run.gate),
    moving: (rank) => rt.lights.mobility.moves(rank),
  }
  return (rt.distanceFields = state)
}

/** Whether the view's reflections march through the field: read from their one reader of their settings, as the view's trace
 *  reads it, asked once the session holds the trace's code and kernels. */
const reflectionsMarch = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.reflection?.settings(rt.context, waterFrontOf(rt)).marchesField

/** How far the world field answers an occlusion cone of the sky light `part`, if the frame holds one. */
const occlusionReach = (settings: WorldFieldSettings, part: SkyLightPart | undefined) =>
  occlusionDistances(
    settings,
    part && part.light.mobility !== 'static'
      ? part.light.occlusionMaxDistance
      : DEFAULT_OCCLUSION_DISTANCE,
    distances,
  ).global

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
  resolveSettingsInto(WORLD_FIELD_RULES, rt.context, state.settings)
  state.buildsRuntime = buildsRuntimeFields(rt)
  // Rays marched through the field (the reflections' scene stage, and the passes that read the surface atlas: the
  // cache's own lighting, the probes' traces) ask it the sizes of a march, and its pages flagged; a pass that reads
  // the surface atlas asks for the object grid beside it (`demandSurfaceAtlas`, set by the last image, reset by the
  // cache's own encode that follows this one).
  const demanded = !!rt.surfaceAtlas?.demanded
  const traced = reflectionsMarch(rt) || demanded
  if (traced) sizeForTraces(state.settings)
  state.skyLight = part
  state.scene.occlusionDistance = occlusionReach(state.settings, part)
  for (let k = 0; k < 3; k++) origin[k] = cam.eye[k] * DISTANCE_FIELD_UNITS_PER_METRE
  const waited = state.scene.refining
  const whole = state.scene.update(
    encoder,
    {
      roots: rt.layout.selectionRoots,
      ranksEpoch: rt.layout.ranksEpoch,
      world: rt.run.gpuSelection?.world,
      moving: state.moving,
      // The roots are read again as a whole when the setting changed; a field built places its own tree's
      // placements alone (`endedFieldsOf`).
      epoch: Number(state.buildsRuntime),
      revision: rootsRevision(),
      writtenRank,
      origin,
      view: cam.world,
      gate: rt.run.gate,
      // The objects' draw distances at the view's scale, an instance's while their cull is on: the cut's.
      held: rt.vis.materialTable.holds,
      drawScale: viewDistanceFactor(rt),
      instanceDrawDistances: readCutSetting(rt, 'cutDrawDistanceCulling'),
      barrier: rt.run.textureConverging,
      frame: rt.run.frame,
      delta,
      traced,
      grid: demanded,
    },
    state.settings,
  )
  // The last of the copies that waited are composited: what the images before gathered of the field is of another, on every view.
  if (waited && !state.scene.refining) rt.run.gate.resourcesChanged(CAUSE.distanceFieldBuilt)
  return whole
}

/** After the image's encoder was submitted: the readbacks the update started map, and a runtime
 *  field's build takes its chunk. The page statistics drawn over the image map theirs with the
 *  debug views' code (`../../modules/instruments/debugViewsCode.ts`). */
export function distanceFieldsSubmitted(
  rt: Pick<WebgpuPagesRuntime, 'distanceFields' | 'runtimeFields'>,
) {
  rt.distanceFields?.scene.submitted()
  rt.runtimeFields?.pace.submitted()
}

/** Held once the runtime fields' builds take no step the last image let go — no half of one in the workers, and the one the device
 *  measures waits for an image's turn (`VoxelPace.turn`), or none is queued —, their plans, chunk and assemblies landed whatever the
 *  workers and the device took: a barrier's wait (`../../frame/render/flush.ts`), so a world flushed after each image builds a field in
 *  the same images, run after run (#1598). Before the first image no build waits for an image (`VoxelPace.loading`): every build asked
 *  so far ends first, so the fields of the first image are the same run after run too. None while no build is queued. */
export function distanceFieldsSettled(rt: Pick<WebgpuPagesRuntime, 'runtimeFields'>) {
  const held = rt.runtimeFields
  if (!held?.fields.building) return undefined
  return held.fields.settled(held.pace.asked)
}

/** Frees the distance fields of `rt`: the scene, and the run-time fields, their builds stopped. */
export function disposeDistanceFields(
  rt: Pick<WebgpuPagesRuntime, 'distanceFields' | 'runtimeFields'>,
) {
  if (rt.distanceFields) releaseSkyOcclusion(rt.distanceFields.occlusion)
  rt.runtimeFields?.fields.dispose()
  rt.runtimeFields = undefined
  rt.distanceFields?.scene.dispose()
  rt.distanceFields = undefined
}
