// A page's module script as a browser runs it: its evaluation, its top-level awaits included,
// goes on while the page's frames are drawn. A script that waits on its world's own time before
// its last lines — `await after(1.5)` through `world.onFrame` before it plays once by itself, as
// the ragdoll pages that play alone do — never ends while no frame moves that time. So the bench
// waits for the script alone while it moves (`untilStands`), as before for a script that ends
// without a frame; once it stands, the page's frames are drawn, the world's clock standing until
// its loads have landed — whatever they take, the script's wait begins at the same instant of its
// world —, then the clock runs a counted, printed number of frames until the script ends
// (`finishScript`, a play's step beside the Dawn machine's frames: `../runs/finishScript.ts`). This
// module, which the site's tests read through the page's run, reaches nothing of that machine.
import { setTimeout as sleep } from 'node:timers/promises'
import { answerActivity, settleAnswers } from '../../kit/answers.ts'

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
