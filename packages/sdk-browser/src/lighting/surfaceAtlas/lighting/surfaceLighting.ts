import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { leastImprintSize } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import { updateFrameFrozen } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import {
  createMeshShadowState,
  encodeMeshShadow,
  releaseMeshShadow,
  type MeshShadow,
  type MeshShadowState,
} from './meshShadow.ts'
import { meshShadowWanted } from './meshShadowSuns.ts'
import { MESH_SUN_STORAGE_BUFFERS } from './meshShadowWgsl.ts'
import { directLayerStale } from './directLayer.ts'
import type { SurfaceAtlas } from '../../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { SURFACE_ATLAS_LIGHTING_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { CutTables } from '../../../geometry/dag/cut/cutReaders.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { Swapped } from '../../rays/sceneTrace/sceneMaskHold.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { LazyComputePass } from '../../../gpu/core/lazyComputePass.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { groupWidth } from '../../../gpu/dispatch/grid.ts'
import { noiseViewOn } from '../../../gpu/noise/blueNoiseTextures.ts'
import type { SkyLightReadSet } from '../../../modules/sky/read/engine.ts'
import type { CloudShadowSet } from '../../atmosphere/cloudShadowRead.ts'
import type { GlobalFieldRead } from '../../distanceField/view.ts'
import { askRayTracing, hasRayTracing, rayTracingOf } from '../../rays/sceneTrace/runtimeRays.ts'
import { createMaskHold, type MaskHold } from '../../rays/sceneTrace/sceneMaskHold.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import {
  sceneMaskProgramsOf,
  type SceneMaskPrograms,
} from '../../rays/sceneTrace/sceneMaskPrograms.ts'
import {
  sceneTraceWords,
  type SceneTrace,
  type SceneTraceWords,
} from '../../rays/sceneTrace/sceneTraceResources.ts'
import { imagePoseRoom } from '../../rays/sceneTrace/imagePoses.ts'
import {
  cullTracedPlacements,
  imageSceneTrace,
  maskHoldReport,
} from '../../rays/sceneTrace/sceneTraceImage.ts'
import type { SurfaceHitResources } from '../hitWgsl.ts'
import type { SurfaceAtlases } from '../atlases.ts'
import type { SurfaceTables } from '../tables.ts'
import {
  fieldShadowKernels,
  fieldShadowMeshKernel,
  fixedKernels,
  shapedKernels,
  stochasticKernels,
  tracedRadiosityKernels,
  tracedShadowKernels,
  type ShapedKernels,
} from './kernels.ts'
import type { AtlasFormat } from '../../lightPattern/renderWgsl.ts'
import type { LightProfileResources } from '../../lightProfile/profileBindings.ts'
import {
  lightPatternContent,
  lightPatternFormatOf,
  lightPatternSlotSize,
  markStandalonePending,
} from '../../../modules/lightPatterns/engine.ts'
import { LIGHTING_PARAMS, lightSlotsOf } from './layout.ts'
import {
  createStandaloneState,
  disposeStandaloneState,
  NO_READY_LIGHTS,
  readyStandalone,
  uploadStandalone,
  type ReadyLight,
  type StandaloneState,
} from './standaloneMask.ts'
import {
  contextPasses,
  directPasses,
  endLightingPasses,
  radiosityPasses,
  type Encoding,
  type FieldShadows,
  type TracedScene,
  type TracedShadows,
} from './passes.ts'
import {
  blankShape,
  feedbackWritten,
  shapeOf,
  stochasticSamplesOf,
  tracedRaysFit,
  writeLightingParams,
  type BufferLimits,
  type HeldShape,
  type LightingImage,
  type LightingShape,
} from './params.ts'
import {
  ensureLighting,
  ensureLightSlots,
  ensureStochastic,
  ensureFieldShadowMasks,
  ensureTracedShadows,
  type FieldShadowMasks,
  type LightingResources,
  type LightSlots,
  type StochasticBuffers,
  type TracedShadowBuffers,
} from './resources.ts'

/**
 * THE SURFACE ATLAS'S LIGHTING FOR AN IMAGE, in one compute pass:
 *
 * 1. the update context (`contextWgsl.ts`): which tiles of which pages are lit this image;
 * 2. the direct light: the depth range of each tile (`tileDepthRangeWgsl.ts`, where the lights are culled to it), the lights of each tile
 *    (`cullWgsl.ts`) gathered into light tiles, placed by slot and compacted (`lightTilesWgsl.ts`), their light on its texels (`directWgsl.ts`), the final light
 *    of the tiles combined (`combineWgsl.ts`). The light's shadows come between the lights of the tiles and their
 *    light: the masks of each light on each tile (`shadowMaskWgsl.ts`; those of a light whose function the atlas holds no slot of
 *    are made by the program of its material, `standaloneMaskWgsl.ts`), the traces they list counted and answered — through the
 *    scene's triangles where the scene has acceleration structures (`surfaceAtlasDirectLightingHardwareRayTracing`, `shadowTraceWgsl.ts`, the scene trace of
 *    `../../rays/sceneTrace/`), else through the distance fields (`fieldShadowWgsl.ts`);
 * 3. the radiosity: the probes' tiles, a ray a thread through the scene's triangles where the scene has acceleration structures
 *    (`surfaceAtlasRadiosityHardwareRayTracing`, the scene trace as the traced shadows' is) else through the world field, the rays filtered, projected on the harmonics, the indirect light of the texels integrated, and the final light of
 *    its tiles combined again (`radiosityBuildWgsl.ts`, `radiosityTraceWgsl.ts`, `radiosityFilterWgsl.ts`,
 *    `radiosityIntegrateWgsl.ts`).
 *
 * What the image has not made — the pipelines still compiling, the budget refusing the memory — leaves the lighting where it was
 * and says so (`why`); the programs of the rays through the scene's triangles alone are not waited for: until they are
 * compiled, and where the cut has no tables or the buffers do not fit the device or its budget,
 * the image's shadows and radiosity rays are the distance field's. The shadows' memory and the scene trace are the
 * state's own, made when they are wanted and given back when they are not: they are no part of the lighting's shape. The scene
 * trace is also the other rays' (`SceneRays`, `inputs.probes`): the probe cache, the view probes and the reflections cast
 * theirs through it, each as its own program compiles, where the image has it. The pages' light settles over images after a change (`settle`: the updates it takes to cycle the atlas and blend): while
 * it does, the frame is not held. A still view (`stillRuns`) runs the updates of `STILL_LIGHTING_RUNS` images in each image it draws: the
 * same updates in the same order — each listing the pages that waited longest, those the previous one lit having waited none —, so the
 * light settles to the same result in a quarter of the images, each costing the lighting's passes again but not the rest of the frame. It updates once an image and never holds a view.
 */

/** The updates a still view runs in each image it draws while its light settles (`stillRuns`). */
const STILL_LIGHTING_RUNS = 4

/** What an image's lighting reads that the frame holds: the lights, the sky, the clouds' shade, the light patterns, the field. */
export interface LightingInputs {
  readonly lights: GPUBuffer
  readonly sky: SkyLightReadSet
  readonly cloudShadow: CloudShadowSet
  readonly lightPattern: GPUTextureView
  /** The light profiles' atlas and sampler, the stand-in's where the scene names none (a lane of 0 never samples it). */
  readonly lightProfile: LightProfileResources
  readonly field: GlobalFieldRead
  /** What the radiosity's rays read of the cache at their hits (`surfaceHitReads`). */
  readonly hit: SurfaceHitResources
  /** The buffer the rays that read the imprints write their feedback into, none while the image writes none (`feedbackBuffer.ts`). */
  readonly feedback?: GPUBuffer
  /** The unit vector the camera looks along, which the scene trace's culling of the placements reads. */
  readonly direction: readonly [number, number, number]
  /** The image's own numbers (`LightingImage`, less what the cache gives). */
  readonly image: Omit<
    LightingImage,
    | 'frame'
    | 'pages'
    | 'historyLost'
    | 'feedback'
    | 'tracedRadiosity'
    | 'fieldShadows'
    | 'stochastic'
    | 'stochasticHistory'
  >
  /** Changes when the lights' transport does: the lighting then settles again. */
  readonly transportEpoch: number
  /** The distance the imprints are kept to round the eye, in centimetres, margin included: the volume the suns' meshes are listed for (`meshShadow.ts`). */
  readonly meshReach: number
  /** Whether the probe cache of the world's probes, the view probes or the reflections cast their rays through the scene's triangles this image: the
   *  scene trace is then made for them as well (`SceneRays`), whatever the lighting's own rays are. */
  readonly probes: boolean
  /** Whether the reflections' mirror rays alone ask for the scene trace: a stage that casts rays by what it finds (`sceneRaysOf`) then finds none. */
  readonly mirrorsAlone: boolean
}

/**
 * The scene trace of an image that the probe cache of the world's probes, the view probes and the reflections cast their rays through
 * (`bounce/cache/`, `bounce/viewProbes/`, `reflections/`), the one the lighting's traced rays use: its parameters are written for the image's eye `frame`
 * and the cut's tables `views` it traces beside, the depth bias the imprints are read at a hit with and the nearest hit that lights
 * anything, in centimetres, and the way a ray avoids the geometry it starts on (`selfIntersections`,
 * `surfaceAtlasHardwareRayTracingAvoidSelfIntersections`). Only the image `frame` it was made for may use it.
 */
export interface SceneRays {
  readonly sceneTrace: SceneTrace
  readonly views: DagReadTables
  readonly depthBias: number
  readonly minHitDistance: number
  /** The least size of an object an imprint of it is kept at, centimetres. */
  readonly imprintLeast: ReturnType<typeof leastImprintSize>
  readonly selfIntersections: number
  readonly frame: number
  /** Whether the reflections' mirror rays alone asked for it (`LightingInputs.mirrorsAlone`). */
  readonly mirrorsAlone: boolean
}

/** The program that traces the suns' shadow through their meshes' fields. */
type MeshKernel = ReturnType<typeof fieldShadowMeshKernel>

/** The suns' mesh shadow an image hands its passes (`FieldShadows.mesh`), as the state holds it, written in place. */
interface HeldMeshShadows {
  lists: MeshShadow
  kernel: MeshKernel
}

/** The shadows through the distance fields an image hands its passes (`FieldShadows`), as the state holds them, written in place. */
interface HeldFieldShadows {
  kernels: FieldShadows['kernels']
  readonly buffers: { masks: GPUBuffer; traces: GPUBuffer }
  mesh: FieldShadows['mesh']
}

/** The stochastic direct light an image hands its passes (`Encoding.stochastic`), as the state holds it, written in place. */
interface HeldStochastic {
  kernels: ReturnType<typeof stochasticKernels>
  buffers: StochasticBuffers
  read: 0 | 1
  temporal: boolean
}

/** What the surface atlas keeps of its lighting. */
export interface SurfaceLightingState {
  shaped?: ShapedKernels
  resources?: LightingResources
  /** The shape of the image's lighting (`shapeOf`), written in place at each image: what its resources are found held for, field by
   *  field (`ensureLighting`), and its passes sized by. */
  readonly shape: HeldShape
  readonly words: Uint32Array<ArrayBuffer>
  readonly pass: LazyComputePass
  /** Why the lighting is not made, or why its shadows traced through the scene's triangles are not, the distance fields then tracing them (a budget
   *  that refused their memory, or buffers past the device's limits); none while all is. */
  why: string | null
  /** The images it still takes to settle. */
  settle: number
  /** How many times the pages' light reached its end, `settle` brought down to zero (`settleRuns`): what a ray read of the pages
   *  before is not their light, and the probes' series that read it opens again (`restartOnLightChange`). */
  lightSettled: number
  /** Whether the light has begun: its inputs were ready once (`lightInputsReady`), and the image number it began at (`noiseFrame`). */
  begun: boolean
  begunAt?: number
  /** The feedback clock (`SurfaceAtlas.feedbackFrame`) at that image: the places the rays write their feedback in the tile count from it. */
  begunFeedback?: number
  epoch: number
  /** Whether the radiosity's history is lost: the atlases or the lighting's memory were made again. */
  historyLost: boolean
  /** Whether the direct-light layer of the atlas may hold light: true until an image has found the direct light off. */
  directHeld: boolean
  /** The traced shadows' memory: their masks and traces, and the scene trace made for the acceleration structures
   *  (the radiosity's traced rays use it too). */
  tracedBuffers?: TracedShadowBuffers
  /** The masks and traces of the shadows traced through the distance fields, held while the scene's triangles do not trace them. */
  fieldBuffers?: FieldShadowMasks
  /** The counters of the light tiles of the scene's lights and the arguments of the dispatches over them, for as many light slots as its lights need. */
  lightSlots?: LightSlots
  sceneTrace?: SceneTrace
  /** The graph programs the passes cut their rays by, and the passes whose kernels are ready for them: the runtime's, kept when the scene trace is made again or given back (`ensureSceneTrace`). */
  readonly maskHold: MaskHold
  /** Says a pass failed to compile for the graph masks (made once from the runtime, with the first image that settles the hold). */
  holdReport?: (pass: string) => void
  /** The scene trace the last image made for the world probes' rays, none where it made none (`sceneRaysOf`). */
  rays?: SceneRays
  /** What evaluating the light patterns the atlas holds no slot of keeps (`standaloneMask.ts`). */
  standalone?: StandaloneState
  /** The content of the light patterns' atlas as the last image read it (`lightPatternContent`), −1 where it read none: a move
   *  settles the light again (`lightPatternsUploaded`). */
  atlasContent: number
  /** The meshes' fields listed for the suns (`meshShadow.ts`): the resources of their lists. */
  readonly meshShadow: MeshShadowState
  /** The volume the suns' meshes are listed for (`meshShadowOf`): the image's eye and the imprints' reach, written in place. */
  readonly meshVolume: { eye: ArrayLike<number>; reach: number }
  /** What the image traces the suns' shadow through their meshes with (`meshShadowOf`): written in place at each image that has
   *  it, made at the first. */
  meshShadows?: HeldMeshShadows
  /** The shadows through the distance fields the image hands its passes (`fieldShadowsOf`): written in place at each image that has
   *  them, made at the first, let go with the masks they name (`releaseField`, a refusal of the masks). */
  fieldShadows?: HeldFieldShadows
  /** The stochastic direct light's memory (`stochasticWgsl.ts`), the half of its history the next image reads, and whether that history holds an image. */
  stochasticBuffers?: StochasticBuffers
  stochasticRead: 0 | 1
  stochasticHistory: boolean
  /** The stochastic direct light the image hands its passes (`stochasticOf`): written in place at each image that has it, made at the
   *  first, let go with the memory it names (`releaseStochastic`, a refusal of the memory). */
  stochastic?: HeldStochastic
}

/** The scene trace the lighting made for the world probes' rays in the image `frame`, none where it made none in that image. */
export const sceneRaysOf = (state: SurfaceLightingState | undefined, frame: number) => {
  const rays = mirrorRaysOf(state, frame)
  return rays?.mirrorsAlone ? undefined : rays
}

/** The scene trace of the image `frame` for the reflections' mirror rays, which also make it where nothing else asks for it. */
export const mirrorRaysOf = (state: SurfaceLightingState | undefined, frame: number) =>
  state?.rays?.frame === frame ? state.rays : undefined

/** What a lighting that has lit nothing holds: no light begun, no history. */
const UNLIT = {
  settle: 0,
  lightSettled: 0,
  begun: false,
  begunAt: undefined,
  begunFeedback: undefined,
  epoch: NaN,
  historyLost: true,
  directHeld: true,
  stochasticRead: 0 as const,
  stochasticHistory: false,
  atlasContent: -1,
} satisfies Partial<SurfaceLightingState>

export function createSurfaceLighting(): SurfaceLightingState {
  return {
    words: new Uint32Array(new ArrayBuffer(LIGHTING_PARAMS.words * 4)),
    shape: blankShape(),
    pass: new LazyComputePass(SURFACE_ATLAS_LIGHTING_PASS),
    why: null,
    maskHold: createMaskHold(),
    meshShadow: createMeshShadowState(),
    meshVolume: { eye: [0, 0, 0], reach: 0 },
    ...UNLIT,
  }
}

/** The lighting begun again as if it had lit nothing, its kernels kept (`restartSurfaceAtlas`). */
export const restartLighting = (state: SurfaceLightingState) => void Object.assign(state, UNLIT)

/** The images the updates take to cycle the atlas and, with the radiosity, to blend: the larger factor times the blend. */
export function settleImages(settings: SurfaceAtlasSettings) {
  const blend = settings.surfaceAtlasRadiosity
    ? settings.surfaceAtlasRadiosityTemporalMaxFramesAccumulated
    : 1
  const cycle = Math.max(
    settings.surfaceAtlasDirectLightingUpdateFactor,
    settings.surfaceAtlasRadiosity ? settings.surfaceAtlasRadiosityUpdateFactor : 0,
  )
  return ceilDiv(cycle * blend, settings.surfaceAtlasLightingUpdateSpeed)
}

/** The lighting's kernels for `shape` and `format`, made — compiling from then on —: those of the
 *  shape made again where it moved (`state.shaped`), and the fixed ones, which it returns. */
function kernelsFor(
  state: SurfaceLightingState,
  device: GPUDevice,
  shape: LightingShape,
  format: AtlasFormat,
) {
  const { shaped } = state
  if (
    !shaped ||
    shaped.maxLights !== shape.maxLights ||
    shaped.compressed !== shape.compressed ||
    shaped.light !== shape.light
  )
    state.shaped = shapedKernels(device, shape.maxLights, shape.compressed, shape.light)
  return fixedKernels(device, format, shape.light)
}

/**
 * The lighting's kernels for the cache's `atlases`, asked as the atlases are made (`../frame.ts`,
 * `ensureGpu`), beside the capture's: they compile while the capture's do, and the first pages
 * captured are lit at the image that captured them — where the lighting's first image asked them,
 * once the capture's had landed, a whole compile more before the imprints had any light. Once an
 * atlas: a shape that moves after is followed by the lighting's own image (`prepared`).
 */
export function askLightingKernels(
  owner: { lighting?: SurfaceLightingState },
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  atlases: SurfaceAtlases,
) {
  const state = (owner.lighting ??= createSurfaceLighting())
  const shape = shapeOf(settings, atlases.side, atlases.compressed, atlases.light),
    format = lightPatternFormatOf(rt)
  kernelsFor(state, device, shape, format)
  askLaterKernels(rt, device, settings, shape, format)
}

/** The program that traces the suns' shadow through the meshes' fields, made — compiling from then
 *  on — where it is wanted: asked by the settings, on a device that binds their lists, the meshes'
 *  fields made and a sun to cast them (`meshShadowWanted`); none otherwise. */
const meshKernel = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  format: AtlasFormat,
) =>
  settings.surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs &&
  device.limits.maxStorageBuffersPerShaderStage >= MESH_SUN_STORAGE_BUFFERS &&
  meshShadowWanted(rt)
    ? fieldShadowMeshKernel(device, format)
    : undefined

/** The kernels of the stages the image lights through after the fixed ones, asked with them while
 *  those compile (`askLightingKernels`, `encodeLighting`) — one image asks them all, where each
 *  stage asked its own once the one before it had compiled, a compile apart: wherever the direct
 *  light is on, the shadows through the distance fields and the suns' meshes' where they are wanted
 *  (`meshKernel`), which every image whose shadows are not traced through the scene's triangles
 *  lights through (`fieldShadowsOf`) — the traced programs still compiling, a scene with no
 *  acceleration structures or its file being read, buffers the device refuses —; and the stochastic
 *  light's where the settings ask it of shadows traced in a scene that has those structures. The
 *  suns' meshes' program asked, none where it is not wanted: the image lights through it as it was
 *  asked (`LightingStep.mesh`), where the image's suns were walked a second time to ask it again. */
function askLaterKernels(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  shape: LightingShape,
  format: AtlasFormat,
) {
  if (!settings.surfaceAtlasDirectLighting) return undefined
  fieldShadowKernels(device, format)
  const mesh = meshKernel(rt, device, settings, format)
  if (settings.surfaceAtlasDirectLightingStochastic && shadowsTraced(settings) && hasRayTracing(rt))
    stochasticKernels(device, format, shape.light)
  return mesh
}

/** What the lighting is made of for this image, or why it is not: the resources and the kernels, compiled. */
function prepared(
  state: SurfaceLightingState,
  device: GPUDevice,
  shape: LightingShape,
  format: AtlasFormat,
  gate: LandingGate,
) {
  const made = ensureLighting(state.resources, device, shape)
  state.why = made.why ?? null
  if (made.resources !== state.resources) state.historyLost = true
  state.resources = made.resources
  if (!state.resources) return undefined
  const fixed = kernelsFor(state, device, shape, format)
  // Every kernel swapped in, each asked whatever the others answer: their landing draws the view again, a page's read waits for them.
  const cull = state.shaped!.cull.swapped(gate),
    combine = state.shaped!.combine.swapped(gate),
    landed = kernelsSwapped(fixed, gate)
  return cull && combine && landed
    ? {
        resources: state.resources,
        shaped: state.shaped!,
        fixed,
      }
    : undefined
}

/** Gives back the traced shadows' memory: the state holds none after. */
function releaseShadowBuffers(state: SurfaceLightingState) {
  state.tracedBuffers?.dispose()
  state.tracedBuffers = undefined
}

/** Gives back the stochastic direct light's memory: the state holds none after, and no history. */
function releaseStochastic(state: SurfaceLightingState) {
  state.stochasticBuffers?.dispose()
  state.stochasticBuffers = undefined
  state.stochastic = undefined
  state.stochasticHistory = false
}

/**
 * @internal What the stochastic direct light is made of for this image: its programs, compiled, and its memory, made again (and its history lost) where the shape changed; none where it is
 * not asked for, the shadows are not traced, the programs are still compiling or the budget refuses the memory (`state.why`). The memory is given back where it is not asked for.
 * What it hands the passes is the state's record (`stochastic`), written in place: once the memory is made, an image allocates nothing.
 */
export function stochasticOf(
  state: SurfaceLightingState,
  device: GPUDevice,
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  format: AtlasFormat,
  traced: boolean,
  gate: LandingGate,
) {
  if (
    !traced ||
    !settings.surfaceAtlasDirectLighting ||
    !settings.surfaceAtlasDirectLightingStochastic
  ) {
    releaseStochastic(state)
    return undefined
  }
  const kernels = stochasticKernels(device, format, shape.light)
  if (!kernelsSwapped(kernels, gate)) return undefined
  const made = ensureStochastic(
    state.stochasticBuffers,
    device,
    shape.directTiles,
    stochasticSamplesOf(settings),
    shape.side,
    settings.surfaceAtlasDirectLightingStochasticTemporal,
  )
  if (made.resources !== state.stochasticBuffers) state.stochasticHistory = false
  const buffers = (state.stochasticBuffers = made.resources)
  state.why = made.why ?? state.why
  if (!buffers) {
    // The memory held was given back: the record that named it goes with it.
    state.stochastic = undefined
    return undefined
  }
  const read = state.stochasticRead,
    temporal = settings.surfaceAtlasDirectLightingStochasticTemporal
  const held = (state.stochastic ??= { kernels, buffers, read, temporal })
  held.kernels = kernels
  held.buffers = buffers
  held.read = read
  held.temporal = temporal
  return held
}

/** Gives back the masks and traces of the shadows traced through the distance fields: the state holds none after. */
function releaseField(state: SurfaceLightingState) {
  state.fieldBuffers?.dispose()
  state.fieldBuffers = undefined
  state.fieldShadows = undefined
}

/** Gives back the traced shadows' memory and the scene trace: the state holds none after. */
function releaseTraced(state: SurfaceLightingState) {
  releaseShadowBuffers(state)
  state.sceneTrace?.dispose()
  state.sceneTrace = undefined
  state.rays = undefined
}

/** What the rays of an image through the scene's triangles are made from — the traced shadows', the radiosity's and the world
 *  probes': the scene's file, the cut's tables, the programs and the light tiles the shadows are sized by (none where only the
 *  radiosity is traced) — or the first condition they lack, `keep` where it is a wait (for the file being read, for the cut's tables,
 *  for the programs that compile off the frame) that leaves the memory they hold, `refused` where the device refuses the buffers
 *  outright: said in `state.why`, beside the budget's refusals. */
type TracedNeeds =
  | { readonly why: string; readonly keep?: boolean; readonly refused?: boolean }
  | {
      readonly why?: undefined
      readonly keep?: undefined
      /** The shadows were wanted and their buffers do not fit the device: the radiosity's rays alone are traced. */
      readonly refused: boolean
      readonly file: RayTracing
      readonly cut: CutTables
      readonly shadows?: ReturnType<typeof tracedShadowKernels>
      readonly radiosity?: ReturnType<typeof tracedRadiosityKernels>
      readonly lightTiles: number
    }

/** Why the device's limits keep rays out of the scene's triangles. */
const TRACED_REFUSED = "the device's limits leave no room for the traced rays' buffers"

/** Whether every one of `kernels` has compiled, each swapped in while it is not (`Kernel.swapped`) under `gate`, the hold's:
 *  every one asked, whatever the others answer; read at each image, it makes nothing. */
function kernelsSwapped(kernels: Record<string, Swapped>, gate: LandingGate) {
  let landed = true
  for (const name in kernels) if (!kernels[name]!.swapped(gate)) landed = false
  return landed
}

/** The maker of the traced shadows' kernels over a set of graph programs, for the format of the masks: one function a device and a format, so that the hold keeps the same from image to image. */
const shadowKernelsMaker = oncePerDeviceKey(
  (device: GPUDevice, format: AtlasFormat) => (programs: SceneMaskPrograms) =>
    tracedShadowKernels(device, format, programs),
)

/** The maker of the traced radiosity's kernels over a set of graph programs, for the format of the light. */
const radiosityKernelsMaker = oncePerDeviceKey(
  (device: GPUDevice, light: LightAtlasFormat) => (programs: SceneMaskPrograms) =>
    tracedRadiosityKernels(device, light, programs),
)

/** Whether one of `kernels` is compiling: read at each image, it makes nothing. */
function kernelsPending(kernels: Record<string, { readonly pending: boolean }>) {
  for (const name in kernels) if (kernels[name]!.pending) return true
  return false
}

/** The kernels `make` makes over the programs `hold` holds for the pass `id` under `key`, where every one has compiled: as the
 *  hold hands them (`HeldKernel.ready`), their stages walked once. */
function heldKernels<K extends Record<string, Swapped & { readonly pending: boolean }>>(
  hold: MaskHold,
  id: string,
  key: string,
  make: (programs: SceneMaskPrograms) => K,
) {
  const held = hold.use(id, key, make, kernelsSwapped, kernelsPending)
  return held?.ready ? held.kernel : undefined
}

/** Whether the settings trace the direct light's shadows through the scene's triangles. */
const shadowsTraced = (settings: SurfaceAtlasSettings) =>
  settings.surfaceAtlasDirectLighting && settings.surfaceAtlasDirectLightingHardwareRayTracing

/** @internal Which of the traced shadows and the traced radiosity the settings ask for: as they
 *  say, whatever the device's hardware (`hardwareRayTracing`), the triangles walked in compute. */
export function tracedWanted(settings: SurfaceAtlasSettings, shape: LightingShape) {
  return {
    shadows: shadowsTraced(settings),
    radiosity: shape.radiosity && settings.surfaceAtlasRadiosityHardwareRayTracing,
  }
}

/** Whether the rays that need the scene trace's buffers alone (the radiosity's and the probes') have room: shadows whose buffers do not
 *  fit the device leave them their rays. */
function tracedAloneFits(
  limits: BufferLimits,
  wanted: boolean,
  scene: SceneTraceWords,
  format: AtlasFormat,
) {
  return wanted && tracedRaysFit(limits, 0, scene, format)
}

/**
 * What the rays of this image through the scene's triangles need, or the first condition they lack: neither the direct light's
 * traced shadows nor the radiosity's traced rays nor the world probes' (`probes`, whose program the probe cache compiles and waits
 * for itself) wanted, the scene without acceleration structures or its file still being read (the first image that wants it asks for it), buffers that do not fit the device, the cut without tables,
 * programs not compiled yet.
 */
function tracedNeeds(
  state: SurfaceLightingState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  shape: LightingShape,
  probes: boolean,
  format: AtlasFormat,
): TracedNeeds {
  const { shadows, radiosity } = tracedWanted(settings, shape)
  if (!shadows && !radiosity && !probes)
    return {
      why: "neither the traced shadows nor the radiosity's nor the probes' traced rays are on",
    }
  askRayTracing(rt)
  const file = rayTracingOf(rt)
  if (!file)
    return hasRayTracing(rt)
      ? { why: 'the acceleration structures are being read', keep: true }
      : { why: 'the scene has no acceleration structures' }
  const selection = rt.run.gpuSelection
  const placements = rt.layout.selectionRoots.length
  const scene = sceneTraceWords(file, placements, selection, imagePoseRoom(rt))
  const wantedTiles = shadows ? shape.directTiles * shape.maxLights : 0
  const shadowsFit = shadows && tracedRaysFit(device.limits, wantedTiles, scene, format)
  if (!shadowsFit && !tracedAloneFits(device.limits, radiosity || probes, scene, format))
    return { why: TRACED_REFUSED, refused: true }
  const lightTiles = shadowsFit ? wantedTiles : 0
  const cut = selection?.cutTables()
  if (!cut) return { why: 'the cut has no tables yet', keep: true }
  // The programs compile off the frame, only those of what is traced, each feature on its own: until a feature's are ready its
  // rays are the distance field's. The kernels are made over the held set of graph programs (`sceneMaskHold.ts`), which a join of the graph
  // replaces only when every pass that casts rays has its kernels ready for the new one.
  const wanted = sceneMaskProgramsOf(rt.vis.rasters, rt.vis.drawsCopies)
  // Settled once an image, before the kernels ask the hold for the set it holds.
  const { maskHold } = state
  state.holdReport ??= maskHoldReport(rt)
  maskHold.settle(wanted, rt.run.frame, state.holdReport, rt.run.gate)
  const traced = {
    shadows: shadowsFit
      ? heldKernels(maskHold, 'surface shadows', format, shadowKernelsMaker(device, format))
      : undefined,
    radiosity: radiosity
      ? heldKernels(maskHold, 'radiosity', shape.light, radiosityKernelsMaker(device, shape.light))
      : undefined,
  }
  if (!traced.shadows && !traced.radiosity && !probes)
    return { why: "the traced rays' programs are not compiled", keep: true }
  return {
    file,
    cut,
    ...traced,
    lightTiles,
    refused: shadows && !shadowsFit,
  }
}

/**
 * The scene the rays of this image are cast through, and the traced shadows made over it, or none where `tracedNeeds` says
 * they are not made — the image then lights through the distance field. Where none is wanted (not for the cut or the programs,
 * which are waited for) the memory they held is given back. Else the scene trace brought up to the image (`imageSceneTrace`) —
 * where the device's budget refuses it, `state.why` says so —; and, where the shadows are traced, their buffers, made once for their size (the
 * memory of the shadows alone is given back where only the radiosity is traced). Where the world probes' rays are cast through it
 * too (`probes`), the scene trace is handed out for the image (`SceneRays`).
 */
function tracedOf(
  state: SurfaceLightingState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  shape: LightingShape,
  eye: ArrayLike<number>,
  direction: LightingInputs['direction'],
  { probes, mirrorsAlone }: Pick<LightingInputs, 'probes' | 'mirrorsAlone'>,
  format: AtlasFormat,
): { traced?: TracedShadows; scene?: TracedScene; rays?: SceneRays } {
  const needs = tracedNeeds(state, rt, device, settings, shape, probes, format)
  if (needs.why !== undefined) {
    if (needs.refused) state.why = needs.why
    if (!needs.keep) releaseTraced(state)
    return {}
  }
  const { file, cut, shadows, radiosity, lightTiles } = needs
  if (needs.refused) state.why = TRACED_REFUSED
  if (shadows) {
    const held = ensureTracedShadows(state.tracedBuffers, device, lightTiles, format)
    state.tracedBuffers = held.resources
    state.why = held.why ?? state.why
  } else releaseShadowBuffers(state)
  const made = imageSceneTrace(state.sceneTrace, rt, device, file, state.maskHold, {
    settings,
    eye,
    direction,
    treeRoot: cut.treeRoot,
  })
  const { sceneTrace } = made
  state.sceneTrace = sceneTrace
  state.why = made.why ?? state.why
  if (!sceneTrace) return {}
  const views = cut.views
  return {
    rays: probes
      ? sceneRaysOver(sceneTrace, views, settings, rt.run.frame, mirrorsAlone)
      : undefined,
    scene: radiosity && { kernels: radiosity, sceneTrace, views },
    traced:
      shadows && state.tracedBuffers
        ? { kernels: shadows, sceneTrace, views, buffers: state.tracedBuffers }
        : undefined,
  }
}

/** The scene rays of the image `frame` cast through `sceneTrace` over the cut's tables `views`: the depth bias the imprints are read at
 *  a hit with, the nearest hit that lights anything and the way a ray avoids the geometry it starts on, as `settings` say. */
export const sceneRaysOver = (
  sceneTrace: SceneTrace,
  views: DagReadTables,
  settings: SurfaceAtlasSettings,
  frame: number,
  mirrorsAlone: boolean,
): SceneRays => ({
  sceneTrace,
  views,
  depthBias: settings.surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias,
  minHitDistance: settings.surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas,
  imprintLeast: leastImprintSize(settings),
  selfIntersections: settings.surfaceAtlasHardwareRayTracingAvoidSelfIntersections,
  frame,
  mirrorsAlone,
})

/** The image's parameters written to the lighting's buffer; a new transport epoch restarts the settling of the light. */
function uploadParams(
  state: SurfaceLightingState,
  device: GPUDevice,
  params: GPUBuffer,
  cache: SurfaceAtlas,
  settings: SurfaceAtlasSettings,
  shape: LightingShape,
  inputs: LightingInputs,
  traces: Pick<
    LightingImage,
    'feedback' | 'tracedRadiosity' | 'fieldShadows' | 'stochastic' | 'stochasticHistory'
  >,
) {
  if (inputs.transportEpoch !== state.epoch) {
    state.epoch = inputs.transportEpoch
    state.settle = settleImages(settings)
  }
  writeLightingParams(state.words, shape, settings, {
    ...inputs.image,
    frame: cache.frame,
    pages: cache.pages.length,
    historyLost: state.historyLost,
    ...traces,
  })
  state.historyLost = false
  device.queue.writeBuffer(params, 0, state.words)
}

/**
 * @internal The suns' shadow through the meshes' fields where the shadows are not traced through the scene's triangles: their lists made before the
 * lighting's pass, and `kernel`, the program that traces through them, as the image asked it (`askLaterKernels`), compiled; else, and the memory
 * of the lists given back where the program is not wanted, the global field's. The volume the lists are made for and what the image hands
 * its passes are the state's, written in place: once the lists' resources are made, an image allocates nothing.
 */
export function meshShadowOf(
  state: SurfaceLightingState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  settings: SurfaceAtlasSettings,
  kernel: MeshKernel | undefined,
  inputs: LightingInputs,
): FieldShadows['mesh'] {
  let lists: MeshShadow | undefined
  if (kernel?.swapped(rt.run.gate)) {
    const volume = state.meshVolume
    volume.eye = inputs.image.eye
    volume.reach = inputs.meshReach
    lists = encodeMeshShadow(state.meshShadow, rt, device, encoder, settings, volume)
  }
  // The lists' memory is given back when the suns' fields are not wanted, not for the gap of an image (programs still compiling).
  if (!kernel) releaseMeshShadow(state.meshShadow)
  if (!lists || !kernel) return undefined
  const held = (state.meshShadows ??= { lists, kernel })
  held.lists = lists
  held.kernel = kernel
  return held
}

/**
 * The shadows traced through the distance fields where the scene's triangles do not trace them: their programs, compiled, and the masks, made
 * for the light tiles, with the suns' meshes where they are listed; none where the direct light is off or
 * the scene's triangles trace the shadows, `waiting` for the programs to compile, `none` where the budget refuses the memory (`state.why` says why).
 * What it hands the passes is the state's record (`fieldShadows`), written in place.
 */
function fieldShadowsOf(
  step: LightingStep,
  traced: boolean,
): FieldShadows | undefined | 'waiting' | 'none' {
  const { state, rt, device, encoder, settings, shape, format, inputs } = step
  if (traced || !settings.surfaceAtlasDirectLighting) {
    releaseField(state)
    releaseMeshShadow(state.meshShadow)
    return undefined
  }
  const kernels = fieldShadowKernels(device, format)
  if (!kernelsSwapped(kernels, rt.run.gate)) return 'waiting'
  // The masks alone are sized by the light tiles the shape holds (`directTiles` of at most `maxLights`): 16 words a tile (32 coloured), under
  // the 128 MiB a binding is granted at the largest atlas, so that no device the lighting runs on lacks room for a binding.
  const held = ensureFieldShadowMasks(
    state.fieldBuffers,
    device,
    shape.directTiles * shape.maxLights,
    format,
  )
  state.fieldBuffers = held.resources
  if (!held.resources) {
    // The masks held were given back: the record that named them goes with them.
    state.fieldShadows = undefined
    state.why = held.why ?? state.why
    return 'none'
  }
  const mesh = meshShadowOf(state, rt, device, encoder, settings, step.mesh, inputs)
  const masks = held.resources.masks,
    traces = state.resources!.standIn
  const field = (state.fieldShadows ??= { kernels, buffers: { masks, traces }, mesh })
  field.kernels = kernels
  field.buffers.masks = masks
  field.buffers.traces = traces
  field.mesh = mesh
  return field
}

/** The updates the image runs: one, or `STILL_LIGHTING_RUNS` in an image drawn only for what settles (`run.stillImage`) while its light
 *  settles. Moving, loading or settled, a view runs one: its image is drawn for the view, not for the light. So does an image whose
 *  further updates would repeat the first, which `settle` would yet count: the update frame frozen (no page is stamped, every update
 *  lists the same ones), the indirect history lost (every update lists every page again), or the direct light's stochastic history
 *  blended (one half and one noise an image). A session that times its converged image (`drawConverged`) times one update. */
function stillRuns(
  rt: WebgpuPagesRuntime,
  state: SurfaceLightingState,
  settings: SurfaceAtlasSettings,
  historyLost: boolean,
  stochastic: boolean,
) {
  const repeats =
    updateFrameFrozen(settings) ||
    historyLost ||
    (stochastic && settings.surfaceAtlasDirectLightingStochasticTemporal)
  return state.settle > 1 && rt.run.stillImage && !repeats && rt.context.drawConverged !== true
    ? Math.min(STILL_LIGHTING_RUNS, state.settle)
    : 1
}

/** The lighting's passes of the image over `encoding`, `runs` updates of them in turn, the encoding then let go by the passes' module
 *  (`endLightingPasses`), then the history the next image blends with, and the image's end. Each update lists the pages that waited longest: the pages the one before lit, stamped with this image, waited none. */
function runLightingPasses(
  state: SurfaceLightingState,
  settings: SurfaceAtlasSettings,
  shape: LightingShape,
  encoding: Encoding,
  runs: number,
) {
  for (let run = 0; run < runs; run++) {
    contextPasses(encoding)
    directPasses(encoding)
    if (shape.radiosity) radiosityPasses(encoding)
  }
  endLightingPasses()
  // The history the next image blends with is the one this image wrote, in the other half; a image that blends none leaves none.
  if (encoding.stochastic && settings.surfaceAtlasDirectLightingStochasticTemporal) {
    state.stochasticRead = state.stochasticRead === 0 ? 1 : 0
    state.stochasticHistory = true
  } else state.stochasticHistory = false
  state.pass.end()
  settleRuns(state, runs)
  return 'lit' as const
}

/** @internal `runs` updates of the pages' light taken off what it still takes to settle; the one that ends it counts the light's end
 *  (`lightSettled`), whatever changed it — pages captured or copied, the lights' transport, the light patterns. */
export function settleRuns(
  state: Pick<SurfaceLightingState, 'settle' | 'lightSettled'>,
  runs: number,
) {
  if (state.settle > 0 && state.settle <= runs) state.lightSettled++
  state.settle = Math.max(0, state.settle - runs)
}

/** What an image's lighting is made over: the state, the session and device, the encoder, the cache and its atlases, the image's inputs, its shape and the kernels and resources it is lit with. */
interface LightingStep {
  readonly state: SurfaceLightingState
  readonly rt: WebgpuPagesRuntime
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly cache: SurfaceAtlas
  readonly settings: SurfaceAtlasSettings
  readonly atlases: SurfaceAtlases
  readonly inputs: LightingInputs
  readonly shape: LightingShape
  readonly format: AtlasFormat
  /** The program that traces the suns' shadow through their meshes, as the image asked it (`askLaterKernels`); none where it is not wanted. */
  readonly mesh: MeshKernel | undefined
  readonly ready: NonNullable<ReturnType<typeof prepared>>
  readonly tables: GPUBuffer
  readonly lightSlots: NonNullable<ReturnType<typeof ensureLightSlots>['resources']>
  readonly slots: number
}

/** What the image lights through beside its step: the scene trace's shadows or the distance fields', scene and rays, the stochastic light and the light patterns apart. */
type LightingParts = Pick<Encoding, 'traced' | 'field' | 'scene' | 'stochastic' | 'standalone'>

/** The encoding of the image's passes over its step and parts. */
function encodingOf(step: LightingStep, parts: LightingParts): Encoding {
  const { state, device, encoder, cache, settings, atlases, inputs, shape } = step
  return {
    ...step.ready,
    lightSlots: step.lightSlots,
    slots: step.slots,
    pass: state.pass.begin(encoder).pass,
    atlases,
    tables: step.tables,
    inputs,
    hit: inputs.hit,
    noise: noiseViewOn(device),
    width: groupWidth(device.limits),
    pages: cache.pages.length,
    indirectTiles: shape.indirectTiles,
    filtered:
      settings.surfaceAtlasRadiositySpatialFilterProbes &&
      settings.surfaceAtlasRadiositySpatialFilterProbesKernelSize > 0,
    cullToTileDepthRange: settings.surfaceAtlasDirectLightingCullToTileDepthRange,
    ...parts,
  }
}

/**
 * @internal The light patterns apart from the atlas written for the image (`uploadStandalone`). A light that joins or leaves them —
 * its material ready at last, its graph's compiler arrived, its function taken off —, or a slot of the atlas the cache reads drawn
 * with new content (`lightPatternContent`: a slot drawn at last, another material, one written; never a clock's nor a detail's
 * redraw, so an animated function costs no update), moves the light its pages hold, which no transport epoch says: the light
 * settles again from that image (`settle`), so a still view is drawn till every page took it, once.
 */
export function lightPatternsUploaded(
  state: SurfaceLightingState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: SurfaceAtlasSettings,
  ready: readonly ReadyLight[],
) {
  const standalone = (state.standalone ??= createStandaloneState(device))
  const prepared = uploadStandalone(standalone, rt, device, ready)
  const atlas = lightPatternContent(rt, 'lightPatternBounce')
  if (standalone.moved || atlas !== state.atlasContent) state.settle = settleImages(settings)
  state.atlasContent = atlas
  return prepared
}

/** The image lit over `step`: the scene trace and the materials of the light patterns apart prepared, the parameters uploaded, the placements the rays can meet chosen, then the passes. */
function lightStep(step: LightingStep) {
  const { state, rt, device, encoder, cache, settings, atlases, inputs, shape, format } = step
  // The light patterns the atlas holds no slot of: those ready have their masks made by the program of their material.
  const standalone = (state.standalone ??= createStandaloneState(device))
  const apart = readyStandalone(standalone, rt, device, format, lightPatternSlotSize(rt, device))
  markStandalonePending(rt, apart.pending)
  const { traced, scene, rays } = tracedOf(
    state,
    rt,
    device,
    settings,
    shape,
    inputs.image.eye,
    inputs.direction,
    inputs,
    format,
  )
  state.rays = rays
  // The placements the rays of this image can meet, and their boxes, are chosen once, before any ray is cast, even in an image that waits below.
  const placed = traced || scene || rays
  if (placed) cullTracedPlacements(rt, encoder, placed.sceneTrace, placed.views)
  const field = fieldShadowsOf(step, !!traced)
  if (field === 'waiting' || field === 'none') return field
  const stochastic = stochasticOf(state, device, shape, settings, format, !!traced, rt.run.gate)
  // The image's own history flag, which the upload clears.
  const historyLost = state.historyLost
  uploadParams(state, device, step.ready.resources.params, cache, settings, shape, inputs, {
    feedback: feedbackWritten(inputs.feedback, hasRayTracing(rt)),
    tracedRadiosity: !!scene,
    fieldShadows: !!field,
    stochastic: !!stochastic,
    stochasticHistory: state.stochasticHistory,
  })
  // The direct light off, every texel of its layer holds none, the listed tiles' and the others' alike: cleared once, as it turns off.
  if (directLayerStale(state, settings)) atlases.clearLayer(encoder, 'direct')
  const encoding = encodingOf(step, {
    traced,
    field,
    scene,
    stochastic,
    // The light patterns apart make masks: none where the image has none (the direct light off).
    standalone: lightPatternsUploaded(
      state,
      rt,
      device,
      settings,
      traced || field ? apart.ready : NO_READY_LIGHTS,
    ),
  })
  const runs = stillRuns(rt, state, settings, historyLost, !!stochastic)
  return runLightingPasses(state, settings, shape, encoding, runs)
}

/**
 * Lights the surface atlas for this image on `encoder`: `lit`, or `waiting` for the programs to compile, or `none` where it
 * has nothing to light or no memory to do it in (`state.why` says why).
 */
export function encodeLighting(
  state: SurfaceLightingState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cache: SurfaceAtlas,
  settings: SurfaceAtlasSettings,
  atlases: SurfaceAtlases,
  tables: SurfaceTables,
  inputs: LightingInputs,
) {
  const shape = shapeOf(settings, atlases.side, atlases.compressed, atlases.light, state.shape)
  const format = lightPatternFormatOf(rt)
  const ready = prepared(state, device, shape, format, rt.run.gate)
  // The lighting whose memory the budget refused lights nothing, and asks no program it would not run.
  if (!state.resources) return 'none'
  const mesh = askLaterKernels(rt, device, settings, shape, format)
  if (!ready) return 'waiting'
  if (!tables.buffer || !cache.pages.length) return 'none'
  const slots = lightSlotsOf(rt.lights.store.capacity)
  const slotted = ensureLightSlots(state.lightSlots, device, slots)
  state.lightSlots = slotted.resources
  if (!slotted.resources) {
    state.why = slotted.why ?? state.why
    return 'none'
  }
  const lightSlots = slotted.resources
  return lightStep({
    state,
    rt,
    device,
    encoder,
    cache,
    settings,
    atlases,
    inputs,
    shape,
    format,
    mesh,
    ready,
    tables: tables.buffer,
    lightSlots,
    slots,
  })
}

/** Gives back the lighting's memory: the state of `owner` holds none after. */
export function disposeSurfaceLighting(owner: { lighting?: SurfaceLightingState }) {
  const lighting = owner.lighting
  if (!lighting) return
  lighting.resources?.dispose()
  lighting.lightSlots?.dispose()
  releaseTraced(lighting)
  releaseField(lighting)
  releaseStochastic(lighting)
  releaseMeshShadow(lighting.meshShadow)
  lighting.maskHold.dispose()
  if (lighting.standalone) disposeStandaloneState(lighting.standalone)
  owner.lighting = undefined
}
