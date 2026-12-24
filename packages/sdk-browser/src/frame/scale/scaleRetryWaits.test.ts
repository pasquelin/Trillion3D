// The waits of the retry alone (`scaleRetry.ts`, `dynamicResolutionCadenceRetrySeconds`), on frames of 60 a second: what begins them
// again. A try that reached a faster cadence left the next one the long wait its failed fellows had doubled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDynamicResolution } from './dynamicResolution.ts'
import { createScaleAim } from './scaleAim.ts'
import { createScaleRetry, forgetRetry, retryCadence } from './scaleRetry.ts'

const RETRY_S = 20
const FRAME_MS = 1000 / 60

function createWindow() {
  const dynamic = createDynamicResolution()
  return {
    timed: true,
    bounds: { auto: true },
    rules: {
      dynamicResolutionCadenceRetrySeconds: RETRY_S,
      dynamicResolutionFrameTimeBudgetMs: 0,
      dynamicResolutionFasterCadence: false,
    },
    dynamic,
    aim: createScaleAim(dynamic.cost),
    tail: undefined,
    retry: createScaleRetry(),
  }
}

/** The seconds at which the retry forgot the load over `seconds`, `held(second)` the refreshes held; `meanwhile` sets the window at each
 *  frame and says whether the page shows it. */
function triesOf(
  seconds: number,
  held: (second: number) => number,
  meanwhile: (w: ReturnType<typeof createWindow>, second: number) => boolean = () => true,
) {
  const w = createWindow(),
    out: number[] = []
  for (let now = 0; now < seconds * 1000; now += FRAME_MS) {
    if (!meanwhile(w, now / 1000)) continue
    w.aim.aim = held(now / 1000)
    w.dynamic.cost.fixedMs = 5
    retryCadence(w, { floor: 1, drawnAt: now })
    if (!(w.dynamic.cost.fixedMs > 0)) out.push(Math.round(now / 1000))
  }
  return out
}

test('failed tries double the wait; the first after one that reached a faster cadence comes after one wait, as the setting says', () => {
  assert.deepEqual(
    triesOf(310, () => 3),
    [20, 60, 140, 300],
  )
  // The try at 140 s reaches 60 images a second at 142: the next, for 120, is due at 162.
  assert.deepEqual(
    triesOf(170, (second) => (second < 142 ? 3 : 2)),
    [20, 60, 140, 162],
  )
})

test('a load, a display or bounds forgotten forget the waits its tries doubled', () => {
  const forgotten = triesOf(
    190,
    () => 3,
    (w, second) => {
      if (Math.abs(second - 150) < FRAME_MS / 2000) forgetRetry(w.retry)
      return true
    },
  )
  assert.deepEqual(forgotten, [20, 60, 140, 170])
})

test('the setting switched off then on, or given another value, forgets the waits its failed tries doubled', () => {
  const set = (changed: number) =>
    triesOf(
      185,
      () => 3,
      (w, second) => {
        if (second >= 145 && second < 150) w.rules.dynamicResolutionCadenceRetrySeconds = changed
        else if (second >= 150 && !changed) w.rules.dynamicResolutionCadenceRetrySeconds = RETRY_S
        return true
      },
    )
  assert.deepEqual(set(0), [20, 60, 140, 170])
  assert.deepEqual(set(10), [20, 60, 140, 155, 175])
})

test('the wait is of frames shown: the setting switched off then on, or a page hidden, begins it again', () => {
  const off = triesOf(
    95,
    () => 3,
    (w, second) => {
      w.rules.dynamicResolutionCadenceRetrySeconds = second >= 10 && second < 70 ? 0 : RETRY_S
      return true
    },
  )
  assert.deepEqual(off, [90])
  const hidden = triesOf(
    95,
    () => 3,
    (_, second) => second < 10 || second >= 70,
  )
  assert.deepEqual(hidden, [90])
})
