import type { ResolvedReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import { readReflectionCaptureSettings } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { createReflectionCaptures } from './capture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { captureSlotFree, drawnBy } from '../../frame/io/captureSlot.ts'
import {
  heldReflectionCaptures,
  reflectionCaptureHosts,
} from '../../frame/render/reflectionCaptureState.ts'
import { skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { skyShown } from '../sky/read/engine.ts'
import { reflectionCapturesRun } from './world/gate.ts'

/**
 * THE REFLECTION CAPTURES IN THE FRAME: the scene's captures (`context.sceneReflectionCapture`, the settings `reflectionCaptures…`) looked
 * at once an image is submitted and, when one is due, drawn aside between two images (`ReflectionCaptures.run`), as the sky light's
 * captured scene is — the look and the start lent to the renderer's sky light step as the code loads (`./capturesLent.ts`) —, and
 * given back at the module's stop or the session's close (`releaseReflectionCaptures`). The lighting reads the cube array they make
 * through the set the module holds (`reflectionCaptureReadOf`).
 */
/** The captures of a store as a list, made again when its revision moves. */
const listed = new WeakMap<object, { revision: number; captures: ResolvedReflectionCapture[] }>()
function capturesOf(store: NonNullable<WebgpuPagesRuntime['context']['sceneReflectionCapture']>) {
  let at = listed.get(store)
  if (at?.revision !== store.revision)
    listed.set(store, (at = { revision: store.revision, captures: [...store.values] }))
  return at.captures
}

/** The recaptures the host asked that the captures of a runtime have answered. */
const answered = new WeakMap<WebgpuPagesRuntime, number>()

/** The distance in metres past which a capture holds the sky: the sky light's threshold, where a sky light that is not static shines
 *  and the sky is shown (`skyShown`: none of it before it lands). */
function skyDistanceOf(rt: WebgpuPagesRuntime) {
  const part = skyLightStateOf(rt).source?.part
  return part && part.light.mobility !== 'static' && skyShown(rt)
    ? part.light.skyDistanceThreshold / 100
    : undefined
}

/** The image was submitted (the main view's, `skyLightSubmitted`): the captures are looked at.
 *  Whether one is due, which `startReflectionCapture` draws once the image's step is over. */
export function reflectionCapturesSubmitted(rt: WebgpuPagesRuntime) {
  const store = rt.context.sceneReflectionCapture
  const { device } = rt.gpu
  if (!store || !device) return false
  let captures = heldReflectionCaptures.get(rt)
  // No capture, or the module off (`reflectionCapturesRun`): nothing is read, made or kept.
  const settings =
    store.count === 0 || !reflectionCapturesRun(rt.context)
      ? undefined
      : readReflectionCaptureSettings(rt)
  // No capture, the module or the setting off: the cubes are freed (nothing is made while it is off), and made again when a capture is added.
  if (!settings?.reflectionCaptures) {
    if (captures) {
      captures.dispose((held) => retireOrDestroy(device, held))
      heldReflectionCaptures.delete(rt)
    }
    return false
  }
  // Its programs started after the first image, no frame held: their landing draws the view again,
  // whose image submitted looks at the captures once more. A capture made between two images draws
  // the views again too: a still one would keep the light of the cube before it; and a run that
  // made none while another is due asks the look that starts it.
  if (!captures)
    heldReflectionCaptures.set(
      rt,
      (captures = createReflectionCaptures(device, {
        failed: (error) => rt.diag.diagnosticFailure('reflection-capture-failed', error),
        landed: () => rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms),
        captured: () => rt.run.gate.resourcesChanged(CAUSE.reflectionCaptured),
        due: () => rt.run.gate.resourcesChanged(CAUSE.captureDue),
      })),
    )
  if (answered.get(rt) !== store.recaptures) {
    if (answered.has(rt)) captures.recapture()
    answered.set(rt, store.recaptures)
  }
  return captures.due({
    revision: store.revision,
    captures: capturesOf(store),
    settings,
    skyDistance: skyDistanceOf(rt),
  })
}

/** The first reflection capture due drawn, in the step that finds the slot free, under way till
 *  its run applied it (`drawnBy`); one due while another capture holds the slot waits for it, told
 *  as it lets go (`captureSlotFree`). */
export function startReflectionCapture(rt: WebgpuPagesRuntime) {
  const captures = heldReflectionCaptures.get(rt),
    host = reflectionCaptureHosts.get(rt)
  if (captures && host && captureSlotFree(rt)) drawnBy(rt.capture, captures.run(host))
}

/** The captures' release (`PassSlotCode.release`): what the session `rt` holds of them given back
 *  — the lighting reads none from now on, their cube array, records and depth stand-in retired
 *  with the image that may still name them —, the module's stop (`Engine.releasePassSlot`) and the
 *  session's close (`releaseSlotsHeld`). A run under way draws nothing more into them. The read
 *  side the lighting binds whatever the captures do — the stand-in of no capture — stays, and so do
 *  their programs, found made by the next captures of the device. Whether it held any: the image
 *  after is then drawn again. */
export function releaseReflectionCaptures(rt: WebgpuPagesRuntime) {
  const captures = heldReflectionCaptures.get(rt)
  if (!captures) return false
  heldReflectionCaptures.delete(rt)
  const { device } = rt.gpu
  captures.dispose((held) => retireOrDestroy(device, held))
  return true
}
