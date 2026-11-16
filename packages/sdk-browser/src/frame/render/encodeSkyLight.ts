import type { SkyLightCapture, SkyLightInputs } from '../../modules/sky/skyLight/capture.ts'
import type { SceneCaptureHost } from '../../modules/sky/skyLight/captureScene.ts'
import { skySceneDue } from '../../modules/sky/skyLight/encodeCapture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { captureSlotFree, drawnBy } from '../io/captureSlot.ts'
import {
  reflectionCapturesLooked,
  reflectionCaptureStarted,
} from '../../modules/reflectionCaptures/engine.ts'

/**
 * THE CAPTURES DRAWN BETWEEN TWO FRAMES: once the main view's image is submitted, the reflection
 * captures and the sky light's captured scene are looked at (`skyLightSubmitted`) and what is due
 * is started once that image's step is over. The sky light's capture itself is encoded in the frame
 * (`../../modules/sky/skyLight/encodeCapture.ts`), its read uniform written by `./skyLightParams.ts`.
 */

/** What the last look at a submitted image found due, started once that image's step is over
 *  (`startDue`): the reflection captures, and the captured scene with its capture, the engine that
 *  draws it and the inputs it is drawn with. Made once a runtime, its start with it. */
type Due = {
  reflections: boolean
  sky: SkyLightCapture | undefined
  host: SceneCaptureHost | undefined
  input: SkyLightInputs | undefined
  start: () => void
}

const dueOf = new WeakMap<WebgpuPagesRuntime, Due>()

function dueFor(rt: WebgpuPagesRuntime) {
  const held = dueOf.get(rt)
  if (held) return held
  const due: Due = {
    reflections: false,
    sky: undefined,
    host: undefined,
    input: undefined,
    start: () => startDue(rt, due),
  }
  dueOf.set(rt, due)
  return due
}

/** The main view's image was submitted: the reflection captures and a captured scene are looked at,
 *  and what is due is drawn aside between two images (`startDue`), never from a capture's own
 *  image. One sent while a capture draws is looked at again once the slot is let go
 *  (`captureSlotFree`): a capture sends the frame held for its slot as it takes it, before. */
export function skyLightSubmitted(rt: WebgpuPagesRuntime) {
  if (rt.views.active !== rt.views.main) return
  if (rt.capture.capturing) return void captureSlotFree(rt)
  const due = dueFor(rt)
  due.reflections = reflectionCapturesLooked(rt)
  const scene = skySceneDue(rt, due)
  // After the step that sent the image — the views drawn beside it, the page's own code after its
  // `render()`, a capture it asks there —: no image of that step finds the slot taken. A microtask,
  // as no place of the engine follows the page's own code: the frame's close (`cpuFrameEnd`) runs
  // inside `world.render()`, before the capture `capture.buffer` asks after it, and a flush's
  // images, an exact read's or a held frame's release reach no close at all.
  if (due.reflections || scene) queueMicrotask(due.start)
}

/** What the last look found due started, once — the first start of the step takes it, those
 *  queued by its other looks find nothing —, each in the step that finds the slot free; while
 *  another capture holds it, it waits for it, told as it lets go (`captureSlotFree`). */
function startDue(rt: WebgpuPagesRuntime, due: Due) {
  const { reflections, sky, host, input } = due
  due.reflections = false
  due.sky = due.host = due.input = undefined
  if (reflections) reflectionCaptureStarted(rt)
  if (sky && host && input && captureSlotFree(rt))
    drawnBy(rt.capture, sky.captureScene(host, input))
}
