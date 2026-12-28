// The page's next animation frame, wherever a proof's page runs: in Chrome, or on Dawn, whose page
// browser (`onDawn.ts`) runs them sixty times a second as a browser does; the wait for the device's
// compiles before one is drawn, and the instant a proof stops waiting for them.
import {
  compilingNow,
  pipelinesSettled,
} from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'

/**
 * The page's next animation frame, at its time: a proof draws each frame in one, as a page does.
 * Between two of them the event loop runs for a display interval — the device's answers arrive on
 * a task (Dawn's Node binding delivers them as a browser does), and the engine's asynchronous work
 * lands meanwhile — and the document timeline the engine reads its frame time from is the frame's.
 */
export const animationFrame = () => new Promise<number>((done) => requestAnimationFrame(done))

/**
 * Settles once no pipeline compile is in flight on `device`, those begun meanwhile included: a proof
 * draws no image while a program compiles — a program landing between two images at
 * a wall-clock instant would draw another history in each run. Refused once none has ended for
 * `COMPILES_WITHIN_MS`: a busy machine compiles a world's programs slowly, one after another, and
 * one that never settles is still named. The ends are read every `COMPILES_STEP_MS`, so the refusal
 * comes that much late at most.
 */
export async function compilesFlushed(device: GPUDevice | undefined) {
  let ended = compilingNow(device)[0]?.done,
    waited = 0
  for (let pending = pipelinesSettled(device); pending; pending = pipelinesSettled(device)) {
    let step: ReturnType<typeof setTimeout> | undefined
    const stepped = new Promise<'step'>((done) => {
      step = setTimeout(() => done('step'), COMPILES_STEP_MS)
    })
    const first = await Promise.race([pending, stepped]).finally(() => clearTimeout(step))
    const [now] = compilingNow(device)
    if (first !== 'step' || now?.done !== ended) {
      ended = now?.done
      waited = 0
    } else if ((waited += COMPILES_STEP_MS) >= COMPILES_WITHIN_MS)
      throw new Error(`A pipeline compile never settled: ${now?.what}`)
  }
}

/** The page's next animation frame at which no pipeline compile is in flight on `device`
 *  (`compilesFlushed`): one begun while the frame was awaited is waited for, and another frame is
 *  taken — a proof draws no frame while a program compiles. */
export async function compiledFrame(device: GPUDevice | undefined) {
  for (;;) {
    await compilesFlushed(device)
    await animationFrame()
    if (!pipelinesSettled(device)) return
  }
}

/** How long a proof waits for compiles with none ending: a compile that never settles fails the
 *  proof by name rather than holding it to the runner's timeout. */
const COMPILES_WITHIN_MS = 60_000

/** How often a wait for compiles looks whether one has ended. */
const COMPILES_STEP_MS = 1000

/** The instant the compiles a proof waits for from now have settled by (`COMPILES_WITHIN_MS`): a
 *  proof that draws while the engine compiles — a material moved into another pass, its old class
 *  drawn meanwhile — waits as long, the device's time and not a count of images. */
export const compilesDeadline = () => performance.now() + COMPILES_WITHIN_MS

/**
 * What `found` answers, asked after each `tick` (a frame drawn), from the first frame it answers on: for at least
 * `frames` frames and, past them, until `ms` of the clock `now` have passed since the wait began — a world opening behind
 * a cold compile, whose frames the compile eats on a busy machine, is given the time and not only a count of frames.
 * Undefined once both have run out.
 */
export async function untilFound<T>(
  tick: () => Promise<void>,
  found: () => T | undefined,
  { frames, ms, now = () => performance.now() }: { frames: number; ms: number; now?: () => number },
) {
  const end = now() + ms
  for (let frame = 0; frame < frames || now() < end; frame++) {
    await tick()
    const value = found()
    if (value !== undefined) return value
  }
  return undefined
}
