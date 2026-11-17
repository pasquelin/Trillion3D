import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import {
  PATH_TRACING_RULES,
  readPathTracingSetting,
} from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  skyLightPending,
  skyLightReadOf,
  skyLightReady,
  skyLightStateOf,
} from '../../frame/render/skyLightState.ts'
import {
  listSwapped,
  stagesPending,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { skyShown } from '../sky/read/engine.ts'
import type { SceneRays } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { airHeld, airTraced } from './airDepth.ts'
import { cloudsAtTime } from './cloudFrame.ts'
import { pathTracingOn } from './enabled.ts'
import { encodePathTracingImage, type PathTracingImageContext } from './encodeImage.ts'
import { admitClouds, admitResources, resourcesOf } from './frameAdmit.ts'
import type { PathTracingState } from './frameState.ts'
import { followRun, writeRecords, type SettledImage } from './frameRun.ts'
import { planOf, shownImage, type PathTracedImage } from './frameShown.ts'
import { releasePathTracing, stateOn } from './frameState.ts'
import { pathTracingRays } from './ownRays.ts'
import {
  fittedToDevice,
  isPayloadView,
  visualizedSettings,
  type PathTracingSettings,
} from './framePlan.ts'
import {
  finishStageOf,
  pathTracingMaker,
  type PathTracingVariant,
  volumeStagesOf,
  type PathTracingPipelines,
} from './pipelines.ts'
import { shadePipelinesFor } from './shadeHitPipelines.ts'
import { classesReadCopies } from '../../materials/graph/surfaceClasses.ts'
import { supportsMultipleClosures } from '../../frame/prepare/closures.ts'

/** The path tracer's settings, by name. */
const PATH_TRACING_FIELDS = Object.keys(PATH_TRACING_RULES) as (keyof typeof PATH_TRACING_RULES)[]

/** The settings the image of `state`'s view runs with: each of `rt` as resolved, compared with the one the view read before, then
 *  shaped for the view (`visualizedSettings`) and the device's largest texture `side` (`fittedToDevice`) — made again only where a
 *  value or the side moved, the same record otherwise. */
function pathTracingSettingsOf(rt: WebgpuPagesRuntime, state: PathTracingState, side: number) {
  const held = state.settings,
    { raw } = held
  let moved = held.effective === undefined || held.side !== side
  for (let at = 0; at < PATH_TRACING_FIELDS.length; at++) {
    const field = PATH_TRACING_FIELDS[at]!
    const value = readPathTracingSetting(rt, field)
    if (Object.is(raw[field], value)) continue
    raw[field] = value
    moved = true
  }
  if (moved) {
    held.side = side
    held.effective = fittedToDevice(visualizedSettings({ ...raw } as PathTracingSettings), side)
  }
  return held.effective!
}

/** The variant of an image's pipelines (`PathTracingVariant`), by whether it traces clouds, its pixels hold several closures and its
 *  hits carry a copy's words: `VARIANTS[clouds * 4 + closures * 2 + copies]`. */
const VARIANTS = [
  'plain',
  'plainCopies',
  'plainClosures',
  'plainClosuresCopies',
  'clouds',
  'cloudsCopies',
  'cloudsClosures',
  'cloudsClosuresCopies',
] as const satisfies readonly PathTracingVariant[]

/** The room of the tracer's resources (`resourcesOf`), worked out again only where what it is worked out of moved. */
function roomOf(
  state: PathTracingState,
  device: GPUDevice,
  settings: PathTracingSettings,
  size: readonly [number, number],
  lightCount: number,
  skySize: number,
  airHeld: boolean,
  weighted: boolean,
  copies: boolean,
) {
  const held = state.room
  if (held) {
    const of = held.of
    if (
      of[0] === device &&
      of[1] === settings &&
      of[2] === size[0] &&
      of[3] === size[1] &&
      of[4] === lightCount &&
      of[5] === skySize &&
      of[6] === airHeld &&
      of[7] === weighted &&
      of[8] === copies
    )
      return held.room
  }
  const room = resourcesOf(device, settings, size, lightCount, skySize, airHeld, weighted, copies)
  state.room = {
    of: [device, settings, size[0], size[1], lightCount, skySize, airHeld, weighted, copies],
    room,
  }
  return room
}

/** The variant of the stages an image waits for, as a number: whether its finish is the view of the payload (`finishStageOf`), whether
 *  the air is traced and whether the clouds are. */
const stagesKey = (visualize: string, air: boolean, clouds: boolean) =>
  (isPayloadView(visualize) ? 4 : 0) + (air ? 2 : 0) + (clouds ? 1 : 0)

/** The stages each set of pipelines waits for, by variant (`stagesKey`): made once each, read by every image. */
const readyStages = new WeakMap<PathTracingPipelines, PreparedPipeline<unknown>[][]>()

/** The pipelines an image waits for: every one it runs, the table of the air only where the air is traced and the map of the clouds only where the clouds are. */
function readyStagesOf(
  pipelines: PathTracingPipelines,
  visualize: string,
  air: boolean,
  clouds: boolean,
) {
  let variants = readyStages.get(pipelines)
  if (!variants) readyStages.set(pipelines, (variants = []))
  return (variants[stagesKey(visualize, air, clouds)] ??= [
    ...pipelines.all,
    finishStageOf(pipelines, visualize),
    ...volumeStagesOf(pipelines, air, clouds),
  ])
}

/** What the mask hold asks of the stages an image runs on a device: whether they are compiled, each swapped in where it is not
 *  (`listSwapped`: the session's first image waits for them, after it no frame is held, a page's read waits for them and their
 *  landing draws the view again); and whether any compile is in flight. One pair for each variant of the stages (the view's
 *  finish, the air, the clouds: `stagesKey`), made once a device; `asked` and `answer` the pipelines `compiled` last walked and
 *  what it found, read by the image after the hold (`heldStagesSwapped`) — the one walk of its stages. */
type StageTests = {
  compiled: (pipelines: PathTracingPipelines, gate: LandingGate) => boolean
  pending: (pipelines: PathTracingPipelines) => boolean
  asked: PathTracingPipelines | undefined
  answer: boolean
}
const stageTests = new WeakMap<GPUDevice, StageTests[]>()
/** @internal The tests of the stages an image of `settings` runs on `device` (`StageTests`). */
export function stageTestsOf(
  device: GPUDevice,
  settings: Pick<PathTracingSettings, 'pathTracingVisualize'>,
  air: boolean,
  clouds: boolean,
) {
  const { pathTracingVisualize: visualize } = settings
  let tests = stageTests.get(device)
  if (!tests) stageTests.set(device, (tests = []))
  const key = stagesKey(visualize, air, clouds)
  const made = tests[key]
  if (made) return made
  const test: StageTests = {
    compiled: (pipelines, gate) => {
      test.asked = pipelines
      return (test.answer = listSwapped(
        device,
        readyStagesOf(pipelines, visualize, air, clouds),
        gate,
      ))
    },
    pending: (pipelines) => stagesPending(readyStagesOf(pipelines, visualize, air, clouds)),
    asked: undefined,
    answer: false,
  }
  return (tests[key] = test)
}

/** @internal Whether the stages of `pipelines`, the set the hold handed, are compiled for the image of `visualize`, `air` and
 *  `clouds`, each swapped in where it is not: the answer the hold's test gave them this image (`tests.compiled`, asked of the set
 *  it holds), read — one walk an image —; a set it fell back on, ready under the stages of another view, walked here. */
export function heldStagesSwapped(
  device: GPUDevice,
  tests: StageTests,
  pipelines: PathTracingPipelines,
  visualize: string,
  air: boolean,
  clouds: boolean,
  gate: LandingGate,
) {
  if (tests.asked === pipelines) return tests.answer
  return listSwapped(device, readyStagesOf(pipelines, visualize, air, clouds), gate)
}

/** The inverse of the image's view and projection, written in place by each image. */
const viewInverse = new Float64Array(16)

/**
 * The image's resources, clouds and kernels settled over the scene `rays` are cast through, its run followed (`followRun`): the
 * resources are admitted first, then the clouds' map on them, so that a refusal of either is known before the clouds, the pipelines and
 * the run's inputs are chosen, and the image goes on without what was refused. None while the budget refuses the resources or a kernel
 * is still compiling.
 */
function settledImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  rays: SceneRays,
): SettledImage | undefined {
  const multiple = supportsMultipleClosures(rt)
  // The hits carry a copy's words where the session draws copies and a graph reads them: a session of no copy runs the plain tracer.
  const copies = rt.vis.drawsCopies && classesReadCopies(rt.vis)
  const shade = shadePipelinesFor(device, multiple, copies)
  const state = stateOn(rt, device)
  const settings = pathTracingSettingsOf(rt, state, device.limits.maxTextureDimension2D)
  const { size } = state
  size[0] = rt.gpu.targetSize[0]
  size[1] = rt.gpu.targetSize[1]
  const { store } = rt.lights
  // The traced air stands for the sky: the sky light's cube is no light of the tracer then, or the sky would be counted twice. A view of the payload only suspends it: its table and the clouds' map stay built (and counted).
  const held = airHeld(settings, store.atmospherePacked)
  const air = airTraced(settings, store.atmospherePacked)
  // The sky not shown yet (`skyShown`) is no light of the paths: the image is of no sky until it lands.
  const skyReady = skyShown(rt) ? skyLightReady(skyLightStateOf(rt)) : undefined
  // The table is built at the cube's size whenever the sky is ready, not only while the sky is traced: a view of the payload suspends the traced air and lights the sky through it, and must neither read a 2x2 table nor remake the resources.
  const skySize = skyReady ? 2 ** skyLightStateOf(rt).uniform[5]! : 0
  const room = roomOf(
    state,
    device,
    settings,
    size,
    store.count + 1,
    skySize,
    held,
    multiple,
    copies,
  )
  if (!admitResources(state, device, room, size)) return undefined
  const clouds = admitClouds(rt, device, state, settings, held, air)
  // The finish of a view whose pixels hold several closures reads the weight of the closure the shade of the hits chose.
  const variant = VARIANTS[(clouds ? 4 : 0) + (multiple ? 2 : 0) + (copies ? 1 : 0)]!
  const tests = stageTestsOf(device, settings, air, !!clouds)
  // What the hold's test walks this image, and only this image's (`heldStagesSwapped`).
  tests.asked = undefined
  const heldKernels = rays.sceneTrace.maskHold.use(
    'path tracing',
    variant,
    pathTracingMaker(device, variant),
    tests.compiled,
    tests.pending,
  )
  if (!heldKernels) return undefined
  const { kernel: pipelines, programs: cutBy } = heldKernels
  // The held set compiling is swapped in: the normal lighting draws the image, no sample is traced, no frame held.
  const { pathTracingVisualize: visualize } = settings
  if (!heldStagesSwapped(device, tests, pipelines, visualize, air, !!clouds, rt.run.gate))
    return undefined
  const image = state.settled
  image.state = state
  image.gpu = state.gpu!
  image.settings = settings
  image.size = size
  image.room = room
  image.air = air
  image.sky = !!skyReady && !air
  image.clouds = clouds
  image.pipelines = pipelines
  image.shade = shade
  image.rays = rays
  followRun(rt, cam, image, cutBy)
  return image
}

/** What an image of the path tracer is encoded from (`encodePathTracingImage`): one record, written by each image before it encodes. */
const CONTEXT = { air: { packed: new Float32Array(0), version: 0 } } as {
  -readonly [K in keyof PathTracingImageContext]: PathTracingImageContext[K]
} & { readonly air: { packed: Float32Array; version: number } }

/**
 * THE IMAGE OF A PATH-TRACED VIEW, its work encoded on `encoder` in the order `planPathTracingFrame` gives: at a restart (`followRun`)
 * the lights' records, the light grid and the sky's table; the sample, traced bounce by bounce and accumulated, with the error chain
 * after it where adaptive sampling is on; the normals in the camera's space where the denoiser asks them (`shownImage`). Returns how to
 * draw the result once the lit image is drawn, or nothing — the normal lighting then draws — while the view is not path traced, the sky
 * is not ready, the tracer's own scene trace (`pathTracingRays`) is not made for this image, or a pipeline is still compiling. A
 * pipeline compiling is swapped in: the session's first image waits for it; after it no frame is held — the normal lighting draws, no
 * sample is traced and the run does not move, a denoiser compiling leaving the samples shown undenoised —, a page's read waits for
 * it, and its landing draws a view at rest again, whose image goes on accumulating with it.
 */
export function preparePathTracing(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
): PathTracedImage | undefined {
  if (!pathTracingOn(rt)) {
    releasePathTracing(rt)
    return undefined
  }
  if (!rt.gpu.hdrView || skyLightPending(rt)) return undefined
  const rays = pathTracingRays(rt, device, encoder, cam)
  if (!rays) return undefined
  const image = settledImage(rt, device, cam, rays)
  if (!image) return undefined
  const { state, gpu, settings, size, room, air, sky, clouds, pipelines } = image
  const plan = planOf(device, rt.run.gate, image)
  const { eye } = state
  eye[0] = cam.eye[0]!
  eye[1] = cam.eye[1]!
  eye[2] = cam.eye[2]!
  const records = writeRecords(rt, device, image, eye)
  if (!records) return undefined
  const { store } = rt.lights
  invertMatrix4(viewInverse, viewProj)
  const context = CONTEXT
  context.device = device
  context.encoder = encoder
  context.pipelines = pipelines
  context.gpu = gpu
  context.settings = settings
  context.frame = plan.frame
  context.counters = state.counters
  context.baseExposure = state.run!.baseExposure
  context.blocks = state.blocks!
  context.tiles = room.tiles
  context.depth = room.depth
  context.lights = records.lights
  context.lightCount = state.lightCount
  context.air.packed = store.atmospherePacked
  context.air.version = store.atmosphereVersion
  context.clouds = cloudsAtTime(clouds, state.cloudTime, state.cloudsAt)
  context.sky = sky ? skyLightReadOf(rt) : undefined
  context.rays = rays
  context.groups = state.groups!
  context.resolve = records.resolve
  context.shade = image.shade
  context.classes = state.classes
  context.passRounds = state.passRounds
  context.viewInverse = viewInverse
  context.viewProjection = viewProj
  context.eye = eye
  context.size = size
  context.latest = state.latest
  const traced = encodePathTracingImage(context)
  state.lightsPending = false
  if (traced !== undefined) state.latest = traced
  // The air's optical depth table is made over several images: the view is drawn again until it is whole.
  if (air && gpu.airDepthBuilding !== '' && gpu.airDepthKey !== gpu.airDepthBuilding)
    state.accumulating = true
  if (state.latest === undefined) return undefined
  return shownImage(rt, device, encoder, cam, image, plan, traced)
}
