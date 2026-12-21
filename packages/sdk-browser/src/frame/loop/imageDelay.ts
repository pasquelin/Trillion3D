// STEP TO CANVAS: how long the main image of a frame takes from its world's step — the frame's
// `beforeFrame` hooks, after which the session's frame begins (`../schedule/render.ts`) — to the
// moment it is put on the canvas, and to the device's answer that it ran the image's work
// (`FrameMetrics.stepToCanvasMs`, `stepToDoneMs`). The step's time travels with the image: the frame
// drawn now (`stepped`), the image waiting for its slot (`waiting`, beside `presentDue`), the one
// owed at its slot (`OwedImage.step`), the frame holding its submit (`held`), then the images the
// device runs, in the order sent (`steps`). One CPU clock at both ends; a frame allocates nothing.
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'

/** The main images whose steps the device's answers are read against, the last sent: past the two
 *  the loop admits, the held one and an explicit render (`../framePaceFlight.ts` `createFlight`). */
const SENT = 4

/** The steps of a run's main images and the two delays last read (`STEP TO CANVAS`). */
export function createImageDelay() {
  return {
    /** When the world's step of the frame drawn now ended, ms on the CPU clock
     *  (`Engine.frameStepped`); NaN once its main image took it (`takeStep`). */
    stepped: Number.NaN,
    /** The step of the main image waiting for its slot (`WebgpuRunState.presentDue`): NaN where
     *  none waits. */
    waiting: Number.NaN,
    /** Whether the main image composed last goes on the canvas with its frame's own submit: one
     *  shown that waits for no slot (`../render/encoder.ts` `waitsForSlot`); false once sent. */
    withFrame: false,
    /** The step of the frame holding its submit for the image owed ahead of it (`slot.ts`). */
    held: Number.NaN,
    /** The steps of the last `SENT` main images the device took, the `sent`-th next. */
    steps: new Float64Array(SENT),
    sent: 0,
    /** The last main image put on the canvas: ms from its step to its put; NaN before one, or where
     *  its step is not known (an image drawn outside a session's frame). */
    toCanvas: Number.NaN,
    /** The main images put on the canvas since the session opened (`stepPut`): with their frame's
     *  submit, or at their slot; none composed and never sent, withheld or dropped. Past 0, the
     *  first image is on screen (`../render/arrivalDither.ts`). */
    put: 0,
    /** The last main image the device answered for: ms from its step to the answer, which comes in
     *  a task of the page some time after the work ends — a bound above the device's own end. */
    toDone: Number.NaN,
    /** When the queue last took a main image, ms on the CPU clock (`imageTaken`), read by its flight
     *  (`slot.ts` `submitMain`); the main images the device answered for, and when the last `SENT`
     *  answers came, the `a`-th at `a % SENT` (`imageRan`): it ended each image's work by then
     *  (`../framePaceFlight.ts` `heard`). */
    sentAt: Number.NaN,
    answers: 0,
    answeredAt: new Float64Array(SENT),
  }
}

export type ImageDelay = ReturnType<typeof createImageDelay>

/** The step of the frame drawn now, taken by its main image (`stepped`, read once). */
export function takeStep(d: ImageDelay) {
  const step = d.stepped
  d.stepped = Number.NaN
  return step
}

/** A main image composed (`../render/encoder.ts` `waitsForSlot`): `shown`, its step waits with it
 *  for its slot where it is `paced` — the image that waited before it dropped, as its due is —,
 *  else goes on the canvas with its frame's submit (`imageSent`); not shown, it goes nowhere. */
export function stepShown(d: ImageDelay, shown: boolean, paced: boolean) {
  d.withFrame = shown && !paced
  if (shown) d.waiting = paced ? d.stepped : Number.NaN
}

/** An image of step `step` put on the canvas now: the delay read (`toCanvas`). */
export function stepPut(d: ImageDelay, step: number) {
  d.put++
  d.toCanvas = cpuNow() - step
}

/** An image of step `step` submitted, which the device `took` as a main image (`steps`): put on the
 *  canvas with this submit where it goes with its frame (`withFrame`) — nothing where the queue took
 *  none. */
export function imageSent(d: ImageDelay, step: number, took: boolean) {
  if (took) {
    d.steps[d.sent % SENT] = step
    d.sent++
    if (d.withFrame) stepPut(d, step)
  }
  d.withFrame = false
}

/** The queue took a main image now (`../render/encoder.ts` `countInFlight`): dated before what
 *  closes its submit, which its lead to the device leaves out (`sentAt`). */
export function imageTaken(d: ImageDelay) {
  d.sentAt = cpuNow()
}

/** The device answered for the oldest of the `inFlight` main images it runs — it answers them in
 *  the order sent —: the delay from its step read (`toDone`), the answer dated (`answeredAt`). */
export function imageRan(d: ImageDelay, inFlight: number) {
  const now = cpuNow(),
    oldest = d.sent - inFlight
  if (inFlight > 0 && oldest >= 0) d.toDone = now - d.steps[oldest % SENT]
  d.answeredAt[d.answers % SENT] = now
  d.answers++
}
