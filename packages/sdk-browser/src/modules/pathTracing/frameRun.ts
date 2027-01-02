import { followOwnWaves } from './ownRays.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { entriesReady } from '../../gpu/bind/bindIdentity.ts'
import { shadeBindEntries } from '../../gpu/bind/bindEntries.ts'
import { shadeResources } from '../../gpu/bind/shadeBindings.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { programSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import type { SceneMaskPrograms } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import type { SceneRays } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { cloudShadowLightsOf, cloudsKey, type PathTracingClouds } from './cloudFrame.ts'
import { createPathTracingGroups, hitShadeResolveEntries } from './encodeGroups.ts'
import { forgetDenoiseHistory } from './encodeDenoise.ts'
import type { PathTracingRoom } from './frameAdmit.ts'
import type { PathTracingState } from './frameState.ts'
import type { PathTracingSettings } from './framePlan.ts'
import type { PathTracingGpu } from './gpuState.ts'
import { hitPlacementsOf } from './hitPlacements.ts'
import { buildPathTracingLights } from './lightRecords.ts'
import type { PathTracingPipelines } from './pipelines.ts'
import { restartCounters, restartReason, runOf } from './restart.ts'
import type { hitShadePipelinesOf } from './shadeHitPipelines.ts'
import { writeLights } from './tables.ts'

/** What an image of the path tracer is traced with once its resources and its kernels are settled. */
export interface SettledImage {
  readonly state: PathTracingState
  readonly gpu: PathTracingGpu
  readonly settings: PathTracingSettings
  readonly size: [number, number]
  readonly room: PathTracingRoom
  /** Whether the air is traced, and whether the sky light's cube lights the paths (never while the air stands for the sky). */
  readonly air: boolean
  readonly sky: boolean
  /** The clouds the paths march, none where they march none. */
  readonly clouds: PathTracingClouds | undefined
  readonly pipelines: PathTracingPipelines
  readonly shade: ReturnType<typeof hitShadePipelinesOf>
  /** The scene the rays are cast through. */
  readonly rays: SceneRays
}

/**
 * The run of `image` followed: started over at a restart — the first image, a change of the settings, the size, the scene, the lights,
 * the sky, the camera or the exposure (`restartReason`) —, the lights' records and the hits' placements then owed; the clouds' time the
 * paths see held for the run.
 */
export function followRun(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  { state, settings, size, air, sky, clouds, rays }: SettledImage,
  cutBy: SceneMaskPrograms,
) {
  const { store } = rt.lights
  // The image's inputs written in place over the state's own.
  const { inputs } = state
  inputs.settings = settings
  inputs.size = size
  inputs.scene = rt.run.gate.revisions.scene
  inputs.poses = rays.sceneTrace.poseRevision()
  inputs.stirs = rays.sceneTrace.stirRevision()
  inputs.lights = store.epoch
  inputs.camera.set(cam.world, 0)
  inputs.camera.set(cam.projection, 16)
  inputs.sky = sky ? skyOf(state, skyLightStateOf(rt).uniform) : NO_SKY
  inputs.air = air ? store.atmosphereVersion : 0
  inputs.clouds = cloudsKey(clouds)
  inputs.cutBy = cutBy
  inputs.cutoutRevision = rays.sceneTrace.cutoutRevision()
  inputs.exposure = preExposureOf(rt).now
  const reason = restartReason(state.run, inputs)
  // A pose hides what else changed: asked again without it. The waves alone stand still, and only where the samples then add up.
  followOwnWaves(
    rt,
    !reason ||
      (reason === 'poses' &&
        state.run!.stirs === inputs.stirs &&
        !restartReason({ ...state.run!, poses: inputs.poses }, inputs)),
  )
  if (reason) {
    state.run = runOf(inputs)
    // The denoised history outlives a restart only where the temporal denoiser is set to run at every image, and not a change of the view's size.
    const keepHistory = settings.pathTracingHistoryDenoiseMode === 2 && reason !== 'size'
    if (!keepHistory) forgetDenoiseHistory(state.denoise)
    restartCounters(state.counters)
    state.latest = undefined
    // Raised as soon as the restart is accepted: an early return after it must not lose what this restart owes.
    state.lightsPending = true
    state.placementsPending = true
  }
  if (!clouds) state.cloudTime = undefined
  else if (reason || state.cloudTime === undefined) state.cloudTime = clouds.time
}

/** The uniform of the sky light (`SkyLightState.uniform`) copied into the state's kept list, made again only where its length moved. */
function skyOf(state: PathTracingState, uniform: ArrayLike<number>) {
  let kept = state.inputs.skyValues
  if (kept.length !== uniform.length)
    kept = state.inputs.skyValues = new Float64Array(uniform.length)
  for (let at = 0; at < uniform.length; at++) kept[at] = uniform[at]!
  return kept
}

/** The sky of an image whose paths the sky light does not light. */
const NO_SKY = new Float64Array(0)

/**
 * The records the image reads, written: its bind groups' cache made for the device, the lights' records where a restart owes them and
 * the hits' placements. Returns the lights written (none where none was owed) and the entries of the resolve's group; false while the
 * surfaces' entries or the shades of the hits are not ready.
 */
export function writeRecords(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  { state, gpu, sky, air, shade }: SettledImage,
  eye: [number, number, number],
) {
  const { store } = rt.lights
  if (state.groupsDevice !== device) {
    state.groups = createPathTracingGroups()
    state.groupsDevice = device
  }
  // The records of the surfaces go up before the group names their texture.
  rt.vis.materialTable.viewFor(device)
  state.resolve ??= hitShadeResolveEntries(shadeBindEntries(shadeResources(rt)))
  if (!entriesReady(state.resolve)) return false
  const lights = state.lightsPending
    ? buildPathTracingLights(
        store,
        eye,
        sky,
        air ? store.atmospherePacked : undefined,
        cloudShadowLightsOf(store),
      )
    : undefined
  if (lights) {
    writeLights(device, gpu, lights)
    state.lightCount = lights.count
  }
  if (state.placementsPending) {
    const placed = hitPlacementsOf(rt)
    // A table the budget refuses leaves the run's restart owing it: the image is not traced on the placements before.
    if (!gpu.writePlacements(placed.words)) return false
    state.placementsPending = false
    state.classes = placed.classes
    state.passRounds = placed.passRounds
  }
  if (!shadesSwapped(device, rt.run.gate, shade, state.classes)) return false
  const { records } = state
  records.lights = lights
  records.resolve = state.resolve
  return records
}

/** Whether the shade of every class of `classes` is compiled, each that is not swapped in (`programSwapped`), whatever the others
 *  answer: the normal lighting draws the image meanwhile, no frame held, and their landing tells `gate`. */
function shadesSwapped(
  device: GPUDevice,
  gate: LandingGate,
  shade: SettledImage['shade'],
  classes: ReadonlySet<number>,
) {
  let ready = true
  for (const key of classes) if (!programSwapped(device, shade.of(key), gate)) ready = false
  return ready
}
