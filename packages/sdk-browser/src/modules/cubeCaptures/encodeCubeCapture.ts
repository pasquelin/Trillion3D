import type { ResolvedCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import {
  CUBE_CAPTURE_RULES,
  readCubeCaptureSetting,
  readCubeCaptureSettings,
  type CubeCaptureField,
  type CubeCaptureSettings,
} from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { createCubeCaptures, type CaptureRun, type CubeCaptures } from './capture.ts'
import { createSceneSight, type SceneSight } from './sceneSight.ts'
import { touchedAny } from './reach.ts'
import { heldExposureOf } from '../../post/exposure/applied.ts'
import { UNIT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { captureSlotFree, drawnBy } from '../../frame/io/captureSlot.ts'
import { heldCubeCaptures, cubeCaptureHosts } from '../../frame/render/cubeCaptureState.ts'
import { skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { skyShown } from '../sky/read/engine.ts'
import { cubeCapturesRun } from './world/gate.ts'

/**
 * THE CUBE CAPTURES IN THE FRAME: the scene's captures (`context.sceneCubeCapture`, the settings `cubeCaptures…`) looked
 * at once an image is submitted and, when one is due, drawn aside between two images (`CubeCaptures.run`), as the sky light's
 * captured scene is — the look and the start lent to the renderer's sky light step as the code loads (`./capturesLent.ts`) —, and
 * given back at the module's stop or the session's close (`releaseCubeCaptures`). The lighting reads the cube array they make
 * through the set the module holds (`cubeCaptureReadOf`). What changed in the scene since the last look (`sceneSight.ts`) asks again,
 * a face per image, the captures it reaches.
 */
/** The captures of a store as a list, made again when its revision moves. */
const listed = new WeakMap<object, { revision: number; captures: ResolvedCubeCapture[] }>()
function capturesOf(store: NonNullable<WebgpuPagesRuntime['context']['sceneCubeCapture']>) {
  let at = listed.get(store)
  if (at?.revision !== store.revision)
    listed.set(store, (at = { revision: store.revision, captures: [...store.values] }))
  return at.captures
}

/** The recaptures the host asked that the captures of a runtime have answered. */
const answered = new WeakMap<WebgpuPagesRuntime, number>()

/** What each runtime's captures see of its scene changing, made and let go with them. */
const sights = new WeakMap<WebgpuPagesRuntime, SceneSight>()

/** The captures of `rt` let go, and their sight of the scene with them. */
function letGo(rt: WebgpuPagesRuntime, captures: CubeCaptures, device: GPUDevice | undefined) {
  heldCubeCaptures.delete(rt)
  sights.get(rt)?.dispose()
  sights.delete(rt)
  captures.dispose((held) => retireOrDestroy(device, held))
}

/** The exposure a capture's view of `rt` is drawn at: the one the engine holds, else none (it runs
 *  no meter); read only where a light blends it in (`sceneSight.ts`). */
const capturesExposure = (rt: WebgpuPagesRuntime) => heldExposureOf(rt)?.exposure ?? UNIT_EXPOSURE

/** The captures of `rt` asked again, a face per image, where what changed in its scene since the
 *  last look reaches them (`CubeCaptures.touched`); its first look takes the scene as it stands. */
function followScene(rt: WebgpuPagesRuntime, captures: CubeCaptures, run: CaptureRun) {
  let sight = sights.get(rt)
  if (!sight) sights.set(rt, (sight = createSceneSight()))
  const touched = sight.take(rt, () => capturesExposure(rt))
  if (touchedAny(touched)) captures.touched(touched, run.captures)
}

/** The distance in metres past which a capture holds the sky: the sky light's threshold, where a sky light that is not static shines
 *  and the sky is shown (`skyShown`: none of it before it lands). */
function skyDistanceOf(rt: WebgpuPagesRuntime) {
  const part = skyLightStateOf(rt).source?.part
  return part && part.light.mobility !== 'static' && skyShown(rt)
    ? part.light.skyDistanceThreshold / 100
    : undefined
}

/** The settings' fields, listed once. */
const SETTING_FIELDS = Object.keys(CUBE_CAPTURE_RULES) as CubeCaptureField[]

/** Whether every setting of `rt` reads as `settings` holds it (`readCubeCaptureSetting`, the
 *  context's one reading of the family). */
function settingsHeld(rt: WebgpuPagesRuntime, settings: CubeCaptureSettings) {
  for (let at = 0; at < SETTING_FIELDS.length; at++) {
    const field = SETTING_FIELDS[at]
    if (readCubeCaptureSetting(rt, field) !== settings[field]) return false
  }
  return true
}

/** The look each runtime's captures were last told, told again while nothing in it moved. */
const runs = new WeakMap<WebgpuPagesRuntime, CaptureRun>()

/** What the captures of `rt` are told at this look (`CaptureRun`): the one told last while the store's revision, the settings and the
 *  sky's distance are as it holds them — nothing made an image —, else one made anew. */
function runOf(
  rt: WebgpuPagesRuntime,
  store: NonNullable<WebgpuPagesRuntime['context']['sceneCubeCapture']>,
) {
  const last = runs.get(rt)
  const skyDistance = skyDistanceOf(rt)
  if (
    last?.revision === store.revision &&
    last.skyDistance === skyDistance &&
    settingsHeld(rt, last.settings)
  )
    return last
  const run: CaptureRun = {
    revision: store.revision,
    captures: capturesOf(store),
    settings: readCubeCaptureSettings(rt),
    skyDistance,
  }
  runs.set(rt, run)
  return run
}

/** The image was submitted (the main view's, `skyLightSubmitted`): the captures are looked at.
 *  Whether one is due, which `startCubeCapture` draws once the image's step is over. */
export function cubeCapturesSubmitted(rt: WebgpuPagesRuntime) {
  const store = rt.context.sceneCubeCapture
  const { device } = rt.gpu
  if (!store || !device) return false
  let captures = heldCubeCaptures.get(rt)
  // No capture, or the module off (`cubeCapturesRun`): nothing is read, made or kept.
  const run = store.count === 0 || !cubeCapturesRun(rt.context) ? undefined : runOf(rt, store)
  // No capture, the module or the setting off: the cubes are freed (nothing is made while it is off), and made again when a capture is added.
  if (!run?.settings.cubeCaptures) {
    if (captures) letGo(rt, captures, device)
    store.recaptured()
    return false
  }
  // Its programs started after the first image, no frame held: their landing draws the view again,
  // whose image submitted looks at the captures once more. A capture made between two images draws
  // the views again too: a still one would keep the light of the cube before it; and a run that
  // made none while another is due asks the look that starts it.
  if (!captures)
    heldCubeCaptures.set(
      rt,
      (captures = createCubeCaptures(device, {
        failed: (error) => rt.diag.diagnosticFailure('cube-capture-failed', error),
        landed: () => rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms),
        captured: () => rt.run.gate.resourcesChanged(CAUSE.cubeCaptured),
        due: () => rt.run.gate.resourcesChanged(CAUSE.captureDue),
        rested: () => {
          if (answered.get(rt) === store.recaptures) store.recaptured()
        },
      })),
    )
  if (answered.get(rt) !== store.recaptures) {
    if (answered.has(rt)) captures.recapture()
    answered.set(rt, store.recaptures)
  }
  followScene(rt, captures, run)
  const due = captures.due(run)
  // The image submitted was drawn with every capture asked: whoever asked them is told.
  if (captures.whole) store.recaptured()
  return due
}

/** The first cube capture due drawn, in the step that finds the slot free, under way till
 *  its run applied it (`drawnBy`); one due while another capture holds the slot waits for it, told
 *  as it lets go (`captureSlotFree`). */
export function startCubeCapture(rt: WebgpuPagesRuntime) {
  const captures = heldCubeCaptures.get(rt),
    host = cubeCaptureHosts.get(rt)
  if (captures && host && captureSlotFree(rt)) drawnBy(rt.capture, captures.run(host))
}

/** The captures' release (`PassSlotCode.release`): what the session `rt` holds of them given back
 *  — the lighting reads none from now on, their cube array, records and depth stand-in retired
 *  with the image that may still name them —, the module's stop (`Engine.releasePassSlot`) and the
 *  session's close (`releaseSlotsHeld`). A run under way draws nothing more into them. The read
 *  side the lighting binds whatever the captures do — the stand-in of no capture — stays, and so do
 *  their programs, found made by the next captures of the device. Whether it held any: the image
 *  after is then drawn again. */
export function releaseCubeCaptures(rt: WebgpuPagesRuntime) {
  const captures = heldCubeCaptures.get(rt)
  // Whoever waits for the captures asked again waits no more: none is made from now on.
  rt.context.sceneCubeCapture?.recaptured()
  if (!captures) return false
  letGo(rt, captures, rt.gpu.device)
  return true
}
