// A page's module script as a browser runs it: its evaluation, its top-level awaits included,
// goes on while the page's frames are drawn. A script that waits on its world's own time before
// its last lines — `await after(1.5)` through `world.onFrame` before it plays once by itself, as
// the ragdoll pages that play alone do — never ends while no frame moves that time. So the bench
// waits for the script alone while it moves (`untilStands`), as before for a script that ends
// without a frame; once it stands, the page's frames are drawn, the world's clock standing until
// its loads have landed — whatever they take, the script's wait begins at the same instant of its
// world —, then the clock runs a counted, printed number of frames until the script ends
// (`finishScript`): the same number at every play, bounded, and refused by name past the bound.
import { setTimeout as sleep } from 'node:timers/promises'
import { READER_EVERY } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/cadence.ts'
import { answerActivity, settleAnswers } from '../../kit/answers.ts'
import { filesReading, readsInFlight } from '../../kit/fileFetch.ts'
import { runFrames, type BenchClock, type FrameRig } from '../capture/frames.ts'

/** A page's script under way (`startScript`): running, ended, or failed with its error. */
export type PageScript = {
  readonly state: 'running' | 'ended' | 'failed'
  readonly error: unknown
}

/** Starts the script `evaluate` runs — the page's module imported — and follows it to its
 *  end. */
export function startScript(evaluate: () => Promise<unknown>): PageScript {
  const script: { state: PageScript['state']; error: unknown } = {
    state: 'running',
    error: undefined,
  }
  Promise.resolve()
    .then(evaluate)
    .then(
      () => {
        script.state = 'ended'
      },
      (error: unknown) => {
        script.state = 'failed'
        script.error = error
      },
    )
  return script
}

/** How long a script stands — not ended, nothing it asked moving — before the bench takes it as
 *  waiting on what only its frames bring, ms. */
const STAND_MS = 1000
/** The time between two looks at the script while it moves, ms. */
const LOOK_MS = 10

/** What `untilStands` reads: the page's answers moving (`answerActivity`), the wait for those
 *  asked (`settleAnswers`), and how long the script must stand. */
type Stand = { activity?: () => number; settle?: () => Promise<void>; standMs?: number }

/**
 * Resolves once `script` ended or failed, or stands: not ended while nothing it asked moved — no
 * file read begun, no message exchanged with a worker, every read landed and the workers idle —
 * for `standMs`. What it waits on then comes with its frames alone (its world's time, an image),
 * or never. No frame is drawn before: a script that ends without one runs as it did.
 */
export async function untilStands(script: PageScript, stand: Stand = {}) {
  const { activity = answerActivity, settle = settleAnswers, standMs = STAND_MS } = stand
  let seen = activity(),
    since = performance.now()
  while (script.state === 'running') {
    await settle()
    await sleep(LOOK_MS)
    const now = activity()
    if (now !== seen) [seen, since] = [now, performance.now()]
    else if (performance.now() - since >= standMs) return
  }
}

/** The most frames of a running clock a script's end is waited for: ten seconds of its world's
 *  time at the bench's 120 Hz. */
const SCRIPT_FRAMES_MOST = 1200

/** What a script that does not end waits on, as far as the bench sees: its files, or neither its
 *  files nor its workers. */
function waitsOn() {
  const reads = readsInFlight()
  return reads
    ? `${reads} file reads in flight (${filesReading().slice(0, 4).join(', ') || 'in a worker'})`
    : 'no file nor worker of the page: a promise none of its frames settled — a wait on its world’s time past the bound, an event no one sends'
}

/**
 * Runs the world's clock frame by frame until `script` ends — a wait on its world's own time
 * passes as the frames move it —, the frames counted and said; none for a script that ended. One
 * reader of the engine's frame time stays open across the frames. Throws the script's own error
 * where it failed, and BENCH_PAGE_SCRIPT, naming what it waits on, where it has not ended after
 * `most` frames. Resolves to the frames run.
 */
export async function finishScript(
  rig: FrameRig,
  clock: BenchClock,
  script: PageScript,
  page: string,
  most = SCRIPT_FRAMES_MOST,
) {
  let frames = 0
  if (script.state === 'running') {
    const time = await rig.world.diagnostic.time.open({ every: READER_EVERY })
    try {
      for (; script.state === 'running' && frames < most; frames++)
        await runFrames(rig, clock, 1, undefined, time)
    } finally {
      time.close()
    }
  }
  const seconds = ((frames * clock.step) / 1000).toFixed(3)
  if (script.state === 'failed') throw script.error
  if (script.state === 'running')
    throw new Error(
      `BENCH_PAGE_SCRIPT: ${page}'s script has not ended after ${frames} frames, ${seconds} s of its world's time: it waits on ${waitsOn()}`,
    )
  if (frames)
    console.error(
      `[bench] ${page}: its script ended after ${frames} frames, ${seconds} s of its world's time from its loads landed`,
    )
  return frames
}
