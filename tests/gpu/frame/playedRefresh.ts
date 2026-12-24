// A refresh of the display the device proofs play (`playedDisplay.ts`), on the played queue
// (`playedQueue.ts`), and the page's CPU clock played with it. A browser's animation frame timestamps
// and `performance.now()` are one clock, and the pace reads them as one: the frames' ticks on the
// first, the device's takes and answers on the second (`framePaceFlight.ts` `queues`, `heard`). A
// display played from 0 beside the machine's own clock read every take minutes ahead of its tick:
// once a run of images was late, the loop left out each tick until the played time caught it up.
import {
  answeredBy,
  type Shot,
} from '../../../packages/sdk-browser/src/frame/paceGridQueue.fixture.ts'
import { awaitsSlot, holdsImage } from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { stepUntil, turns } from '../../kit/turns.ts'
import { REFRESH } from './playedDisplay.ts'
import type { playQueue, watchSubmits } from './playedQueue.ts'

/** The event loop's turns a frame drawn apart from its tick is waited for at most. */
const APART_TURNS = 16

/** The CPU clock (`performance.now`) on the played display's time: from a refresh's callbacks' start
 *  (`begin`) it runs with the machine's; between two refreshes it stops where the next begins
 *  (`idle`), so it never goes back. `real`: the machine's own. */
export function playClock() {
  const real = performance.now.bind(performance),
    clock = { base: 0, from: real(), until: 0 },
    now = () => Math.min(clock.base + real() - clock.from, clock.until)
  performance.now = now
  return {
    real,
    begin: (at: number) => void Object.assign(clock, { base: at, from: real(), until: Infinity }),
    idle: (until: number) => void (clock.until = Math.max(until, now())),
    restore: () => void delete (performance as { now?: unknown }).now,
  }
}

type Played<T> = ReturnType<typeof playQueue<T>>
/** What a frame drawn at a refresh is read with: the engine timer's last reading and its lead. */
type Read = { timer: number | null; lead: number }

/** The loop's images told as the played queue runs them at `at` ms: how many the device still runs,
 *  and when it answered for the others. */
function tellFlight(
  { run }: WebgpuPagesRuntime,
  shots: readonly Shot[],
  inFlight: number,
  at: number,
) {
  run.gpuFramesInFlight = inFlight
  answeredBy(shots, at, 0, run.delay)
}

/**
 * Refresh `k` played: the loop's images in flight and the device's answers told as the played queue
 * runs them, the page's display run with its submits heard on the played `clock`, then the frame it
 * drew (`drawnOf`) placed by its GPU time — its work alone on the device, the timer's reading, else
 * the device's answer — and by whether its image waits for its slot or its frame holds its submit.
 */
export async function playRefresh<T extends Read & { gpu: number; answer: number }>(
  k: number,
  parts: {
    clock: ReturnType<typeof playClock>
    display: { refresh: (k: number) => void }
    watch: ReturnType<typeof watchSubmits>
    images: Played<T>
    runtime: WebgpuPagesRuntime | undefined
    device: GPUDevice | undefined
  },
  drawnOf: () => (Read & Omit<T, 'gpu' | 'answer'>) | undefined,
) {
  const { clock, display, watch, images, runtime, device } = parts
  if (runtime) tellFlight(runtime, images.shots, images.inFlight(k), images.begins(k))
  clock.begin(images.begins(k))
  watch.begin()
  display.refresh(k)
  const handed = watch.elapsed()
  // A tick that put an image on the canvas draws its frame in a task of its own, once the rendering
  // update after the callbacks showed that image (`frameScheduler.ts` `framesApart`): waited for,
  // where the tick left one to draw; one left out at a reduced rate put its image alone.
  await stepUntil(() => !watch.apart() || drawnOf(), APART_TURNS, turns, 1)
  const heard = watch.end(handed),
    drawn = drawnOf()
  clock.idle((k + 1) * REFRESH)
  if (!drawn || !device || !runtime) return images.refresh(k, heard)
  const { scale } = runtime.views.main,
    slot = {
      waits: awaitsSlot(runtime),
      due: runtime.run.presentDue,
      holds: holdsImage(runtime),
    },
    start = clock.real()
  await device.queue.onSubmittedWorkDone()
  const answer = clock.real() - start,
    gpu = drawn.timer ?? answer,
    composed = { after: scale.presentsAfter, refresh: scale.refreshMs },
    info = { ...drawn, gpu, answer } as unknown as T
  images.refresh(k, heard, { gpu, lead: drawn.lead, ...composed, ...slot, info })
}
