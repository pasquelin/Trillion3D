import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { compiledOrSwapped } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  TRANSLUCENT_LIGHT_VOLUME_RULES,
  type TranslucentLightVolumeValues,
} from '../../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import { writeDividedVector3 } from '../../../../math/src/vector/vector.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litImageShown } from '../../frame/prepare/lit.ts'
import { cloudShadowOf } from '../../frame/render/encodeCloudShadow.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { cloudShadowStandIn } from '../../lighting/atmosphere/cloudShadowStandIn.ts'
import { ambientCubemapReady } from '../../lighting/deferred/ambientCubemapFrame.ts'
import { lightPatternResources } from '../lightPatterns/engine.ts'
import {
  pagedShadowConsumerResources,
  pagedShadowOrStandIns,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import type { CascadeView } from './bounds.ts'
import { sampledTranslucencyCells, sampledVolumeFog } from '../sampledLights/engine.ts'
import {
  createTranslucentLightVolumeGpu,
  type TranslucencyInputs,
  type TranslucentLightVolumeGpu,
} from './gpu.ts'
import {
  disposeTranslucentLightVolume,
  type TranslucentLightVolumeState,
} from '../../lighting/translucency/read.ts'
import { translucentLightVolumeRuns } from './world/gate.ts'

const newState = (): TranslucentLightVolumeState => ({
  get bytes() {
    return this.gpu?.bytes ?? 0
  },
})

/** The volume's settings as this image reads them: one object, rewritten. */
const resolved = {} as TranslucentLightVolumeValues
const settingsOf = (rt: WebgpuPagesRuntime) =>
  resolveSettingsStamped(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, resolved)

/** The camera's axes this image places the cascades by: written here, never allocated; its eye the
 *  last image's camera's until a session's close. */
const forward = new Float64Array(3)
const right = new Float64Array(3)
const up = new Float64Array(3)
const view: { -readonly [K in keyof CascadeView]: CascadeView[K] } = frameRecord({
  eye: forward,
  forward,
  right,
  up,
  scaleX: 1,
  scaleY: 1,
  perspective: true,
})

/** What the image tells the volume's passes, rewritten each image — nothing is allocated — and let go when the image is encoded: no
 *  GPU object is held past it. */
const inputs: {
  -readonly [K in Exclude<keyof TranslucencyInputs, 'lights'>]: TranslucencyInputs[K] | undefined
} & {
  lights: { -readonly [K in keyof TranslucencyInputs['lights']]: TranslucencyInputs['lights'][K] }
} = {
  camera: view,
  settings: resolved,
  lights: {
    packed: [],
    kindOf: () => 0,
    count: 0,
    capacity: 0,
    simple: {
      packed: new Float32Array(0),
      count: 0,
      capacity: 0,
      affectsTranslucency: () => false,
    },
  },
  lightBuffer: undefined,
  pagedShadow: undefined,
  lightPattern: undefined,
  cloudShadow: undefined,
  ambientCubemap: undefined,
  preExposure: 1,
  previousPreExposure: 1,
  exposure: 1,
  cut: false,
  image: 0,
  mlVolume: undefined,
  sampleCells: undefined,
}

/** What `inputs` holds of the lights outside an image: its own stand-ins, none of a session's store.
 *  Given back at each image's end with its GPU objects, not at a session's close: `inputs` is no frame
 *  record (`frameRecord`), as it holds the stamped settings `resolved` as a part, which a rest would
 *  empty while their stamp still vouches for them. */
const NO_LIGHTS = { ...inputs.lights }

/** The image the translucent light volume's own samples are drawn for (`sampleCells`), set while `withVolume` runs. */
const sampling: { rt?: WebgpuPagesRuntime; cam?: EngineCamera } = {}
const sampleCells: NonNullable<TranslucencyInputs['sampleCells']> = (pass, cascades, dim) =>
  sampledTranslucencyCells(sampling.rt!, sampling.cam!, pass, cascades, dim)

/** Whether the scene's surfaces read the volume: some blended item the pass draws is lit from it
 *  (`TransparentTable.volumeReaders`, the count of `readsVolume` items, which grows with the table, starts again from zero when
 *  the table is rebuilt, and counts out the items a class move retired), the setting is on and the lit image is shown. It reads no
 *  frame's run count, so the first frame already asks the passes; it stops once no drawn item reads it, as `made` does: never asked
 *  again by a frame's entry for an image that lets it go. */
const wanted = (rt: WebgpuPagesRuntime, settings: TranslucentLightVolumeValues) =>
  translucentLightVolumeRuns(rt.context) &&
  settings.translucentLightVolume &&
  litImageShown(rt) &&
  !!rt.blendState.table?.volumeReaders

/** Whether the volume is made this image: it is wanted and the blend draws runs. */
const made = (rt: WebgpuPagesRuntime, settings: TranslucentLightVolumeValues) =>
  rt.blendState.runCount > 0 && wanted(rt, settings)

/** The volume's GPU work made where there is none: its pipelines compile off the frame, the frames waiting for them before the
 *  session's first image alone — none where the layers lit from it compiled them before they joined (`prepareTranslucentLightVolume`). */
function start(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: TranslucentLightVolumeState,
  settings: TranslucentLightVolumeValues,
) {
  held.gpu ??= createTranslucentLightVolumeGpu(device, (error) =>
    rt.diag.diagnosticFailure('translucent-light-volume-program-failed', error),
  )
  // The pipelines of the marked cells compile only where the setting asks them.
  if (settings.translucentLightVolumeMarkVoxels) held.gpu.askMarks()
}

/** Starts the volume's GPU work once a scene's surfaces are lit from it, at a frame's entry: before the session's first image the
 *  frames wait for its pipelines, after it they are started, no frame held (`askVolumeStages`). A scene whose surfaces are lit
 *  forward makes nothing, and reads no setting. */
export function askTranslucentLightVolume(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!rt.vis.blendPipelines?.translucentLightVolume) return
  const settings = settingsOf(rt)
  if (wanted(rt, settings))
    start(rt, device, (rt.gpu.translucentLightVolume ??= newState()), settings)
}

/**
 * Runs `use` over the volume of this image, its compute pass `steps` and what the image tells its passes (`inputs`, rewritten here and let go of when `use` returns):
 * the camera's axes the cascades are placed by, the lights, the shadow maps, the exposure. A scene whose surfaces are lit forward, or with the
 * setting off, makes nothing and lets go of what it held; none too where the lights or the pipelines are not there yet. `last`: the
 * image's last use, which alone moves the camera-cut revision on (the preparation of the marks, before it, reads the same cut).
 */
function withVolume<T>(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  steps: ComputeRun,
  use: (volume: TranslucentLightVolumeGpu, steps: ComputeRun, input: TranslucencyInputs) => T,
  last = true,
) {
  const { gpu, lights } = rt
  const settings = settingsOf(rt)
  if (!made(rt, settings))
    return void (gpu.translucentLightVolume && disposeTranslucentLightVolume(gpu, device))
  const held = (gpu.translucentLightVolume ??= newState())
  start(rt, device, held, settings)
  const volume = held.gpu!
  const buffer = lights.buffer
  // Its programs swapped in as one set (`compiledOrSwapped`): asked before the session's first image,
  // which waits for them, started after it, no frame held — no volume built until they landed, the
  // surfaces reading black as while the setting is off —, their landing drawing the view again once.
  if (
    !buffer ||
    !gpu.deferred ||
    !compiledOrSwapped(device, volume.programs, rt.run.gate, CAUSE.programLanded)
  )
    return void volume.reset()
  const { placeholders } = gpu.deferred
  const cut = rt.run.gate.temporalRevision !== held.revision
  if (last) held.revision = rt.run.gate.temporalRevision
  writeCameraView(cam)
  const pre = preExposureOf(rt)
  writeLights(lights)
  inputs.lightBuffer = buffer
  inputs.pagedShadow = pagedShadowOrStandIns(pagedShadowConsumerResources(rt), placeholders)
  // The injection is a lighting of the deferred kind: it reads the atlas where the opaque lighting does.
  inputs.lightPattern =
    lightPatternResources(rt, 'lightPatternDeferred') ?? placeholders.lightPattern
  inputs.cloudShadow = cloudShadowOf(rt) ?? cloudShadowStandIn(device)
  inputs.ambientCubemap = ambientCubemapReady(rt)
  inputs.preExposure = pre.now
  inputs.previousPreExposure = pre.previous
  inputs.exposure = pre.exposure
  inputs.cut = cut
  inputs.image = rt.run.frame
  inputs.mlVolume = sampledVolumeFog(rt)
  sampling.rt = rt
  sampling.cam = cam
  inputs.sampleCells = sampleCells
  try {
    return use(volume, steps, inputs as TranslucencyInputs)
  } finally {
    letGoImage()
  }
}

/** The camera's axes and projection the cascades are placed by (`view`, `forward`, `right`, `up`). */
function writeCameraView(cam: EngineCamera) {
  cameraForward(forward, cam.world)
  writeDividedVector3(right, 0, cam.world[0], cam.world[1], cam.world[2])
  writeDividedVector3(up, 0, cam.world[4], cam.world[5], cam.world[6])
  view.scaleX = cam.projection[0]
  view.scaleY = cam.projection[5]
  view.perspective = cam.perspective === 1
  view.eye = cam.eye
}

/** The lights listed for the cells to take in, from the store; the lights off (`lampsOn`), none,
 *  the stand-ins kept (`NO_LIGHTS`). */
function writeLights(lights: WebgpuPagesRuntime['lights']) {
  if (!lights.lampsOn) return
  inputs.lights.packed = lights.store.packed
  inputs.lights.kindOf = lights.store.kindOf
  inputs.lights.count = lights.store.count
  inputs.lights.capacity = lights.store.capacity
  inputs.lights.simple = lights.store.simple
}

/** What `inputs` and `sampling` named of an image let go once its uses returned: its GPU objects,
 *  its lights' store, its runtime and camera. */
function letGoImage() {
  inputs.lightBuffer =
    inputs.pagedShadow =
    inputs.lightPattern =
    inputs.cloudShadow =
    inputs.ambientCubemap =
    inputs.mlVolume =
    inputs.sampleCells =
      undefined
  sampling.rt = sampling.cam = undefined
  Object.assign(inputs.lights, NO_LIGHTS)
}

/** The uses of an image's volume (`withVolume`), one function each: an image makes no closure. */
const prepareMarks = (
  volume: TranslucentLightVolumeGpu,
  steps: ComputeRun,
  input: TranslucencyInputs,
) => volume.prepare(steps, input)
const encodeVolume = (
  volume: TranslucentLightVolumeGpu,
  steps: ComputeRun,
  input: TranslucencyInputs,
) => volume.encode(steps, input)

/**
 * The cells of the volume the surfaces will read, to be marked before the volume is built (`translucentLightVolumeMarkVoxels`): the cascades
 * placed and the marks emptied. Returns where the surfaces mark (`TranslucentLightVolumeGpu.prepare`: the frame uniform and the texture the
 * fragments of `translucentLightVolumeMarkWgsl` read and write), none where the cells are not marked this image — `encodeTranslucentLightVolume`
 * then lights every cell. Called once an image, after the lights are uploaded and before the pass that marks.
 */
export function prepareTranslucentLightVolumeMarks(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
) {
  return withVolume(rt, device, cam, steps, prepareMarks, false)
}

/**
 * The translucent light volume of this image, built before the blends read it (after the shadow maps it reads): the cascades placed
 * round the camera, the light of the lights each reaches injected — over the cells the surfaces marked (`prepareTranslucentLightVolumeMarks`),
 * or every cell —, filtered (`createTranslucentLightVolumeGpu`). A scene whose surfaces are lit forward, or with the setting off, makes nothing
 * and lets go of what it held.
 */
export function encodeTranslucentLightVolume(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
) {
  withVolume(rt, device, cam, steps, encodeVolume)
}
