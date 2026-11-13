// The display the device proofs play (`vehicleCadencePage.ts`), as the pace grid models one
// (`packages/sdk-browser/src/frame/paceGridQueue.fixture.ts`, the browser's order with it): one GPU
// queue running each submit's work in submit order, each canvas texture taken shown at the first
// refresh after the rendering update that hands it (`handOver`) once its work has ended. Fed with
// what the page and the device really did — each submit at the time the page made it, from its
// refresh's callbacks' start (the real CPU lead, never the engine's reading of it), each canvas
// texture taken between two submits, each frame's GPU time as the device timed it —, never with
// the engine's own idea of when an image shows: a submit after which the loop's images in flight
// rose is a frame's work, the frames' in draw order; a canvas texture taken carries the image the
// engine's slot names as it takes it — the owed image its release has just cleared (`loop/slot.ts`
// `release`), else the image whose slot is due (`presentDue`) —, or the frame's own with its work,
// never the oldest waiting.
import {
  createQueue,
  dueOf,
  handOver,
  inFlight as stillRunning,
  PRESENT_MS,
  put,
  run,
  shotOf,
  showAll,
  updateAfter,
  type Shot,
} from '../../../packages/sdk-browser/src/frame/paceGridQueue.fixture.ts'
import {
  allowed,
  broken,
  judge,
  SHARE_C,
  shows,
  underC,
} from '../../../packages/sdk-browser/src/frame/paceGridRule.fixture.ts'
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import { awaitsSlot, holdsImage } from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { REFRESH } from './playedDisplay.ts'

/** When the played display's refresh `refresh` comes, ms. */
const vsyncAt = (refresh: number) => refresh * REFRESH
/** A submit of one refresh: ms after its callbacks began, whether a canvas texture was taken since
 *  the submit before and the slot's due it was named for (`named`, NaN: none named), and the
 *  loop's images in flight before it. */
type Submit = { at: number; took: boolean; due: number; inflight: number }
/** A refresh's submits, each a frame's work where the images in flight rose after it (`main`), each
 *  past its rendering update (`later`: in the task the loop draws its frame in after it); when that
 *  update came — its callbacks' end — and when its last task ended, ms. */
type Placed = Submit & { main: boolean; later: boolean }
type Refresh = { update: number; ended: number; submits: Placed[] }
type Run = WebgpuPagesRuntime['run']
type Owed = NonNullable<Run['owed']>

/** The due of the owed image the slot's release clears before putting it on the canvas
 *  (`loop/slot.ts` `release`), heard as the slot writes its record (`OwedImage.due`). */
function hearReleases(run: Run) {
  const heard = { released: NaN }
  const wrap = (owed: Owed | undefined) => {
    if (!owed) return owed
    let due = owed.due
    Object.defineProperty(owed, 'due', {
      configurable: true,
      enumerable: true,
      get: () => due,
      set(value: number) {
        if (Number.isFinite(due) && !Number.isFinite(value)) heard.released = due
        due = value
      },
    })
    return owed
  }
  let owed = wrap(run.owed)
  Object.defineProperty(run, 'owed', {
    configurable: true,
    enumerable: true,
    get: () => owed,
    set: (value: Owed | undefined) => void (owed = wrap(value)),
  })
  return heard
}

/** The device's submits and the canvas's takes as the page makes them, refresh by refresh, each
 *  take named by the slot of the runtime `runOf` gives — the owed image just released, else the
 *  image whose slot is due —; the images in flight read on it. */
export function watchSubmits(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  runOf: () => WebgpuPagesRuntime | undefined,
) {
  const log: Submit[] = [],
    at = { start: 0, took: false, due: NaN },
    heard = { of: undefined as Run | undefined, releases: { released: NaN } },
    { queue } = device,
    submit = queue.submit.bind(queue)
  const hear = () => {
    const run = runOf()?.run
    if (run && heard.of !== run) Object.assign(heard, { of: run, releases: hearReleases(run) })
    return run
  }
  hear()
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    const inflight = hear()?.gpuFramesInFlight ?? 0
    log.push({ at: performance.now() - at.start, took: at.took, due: at.due, inflight })
    // A release whose present took no texture before this submit put nothing on the canvas.
    at.took = false
    at.due = heard.releases.released = NaN
    return submit(buffers)
  }
  const context = canvas.getContext('webgpu')!,
    take = context.getCurrentTexture.bind(context)
  context.getCurrentTexture = () => {
    const run = hear(),
      { released } = heard.releases
    heard.releases.released = NaN
    at.took = true
    at.due = Number.isFinite(released) ? released : (run?.presentDue ?? NaN)
    return take()
  }
  return {
    /** A refresh's callbacks begin. */
    begin() {
      log.length = 0
      at.start = performance.now()
      at.took = false
      at.due = NaN
    },
    /** The ms since the refresh's callbacks began. */
    elapsed: () => performance.now() - at.start,
    /** The refresh's last task ended, its rendering update come `update` ms after its callbacks
     *  began, `after` images in flight. */
    end: (after: number, update: number): Refresh => ({
      update,
      ended: performance.now() - at.start,
      submits: log.map((entry, i) => ({
        ...entry,
        main: (log[i + 1]?.inflight ?? after) > entry.inflight,
        later: entry.at > update,
      })),
    }),
  }
}

/** A frame drawn at a refresh: its GPU time and its CPU lead (its encode's end from its refresh),
 *  ms; the pace's `presentsAfter` and refresh as it was composed; whether its image waits for its
 *  slot (`awaitsSlot`), when that slot is due on the slot's record (`presentDue`, NaN: none), and
 *  whether its frame holds its submit; what the proof reads of it. */
type Drawn<T> = {
  gpu: number
  lead: number
  after: number
  refresh: number | null
  waits: boolean
  due: number
  holds: boolean
  info: T
}

/** The played display: its images (`shots`, with what the proof read of each, `infos`). */
export function playQueue<T>() {
  const queue = createQueue(),
    shots: Shot[] = [],
    infos: T[] = [],
    unsent: Shot[] = [],
    state = { busy: 0, last: undefined as Shot | undefined }
  return {
    shots,
    infos,
    /** The images begun from refresh `from` on that went on the canvas, of those `kept`. */
    handedFrom: (from: number, kept: (info: T) => boolean) =>
      shots.filter((shot, i) => shot.presents > 0 && shot.k >= from && kept(infos[i])).length,
    /** Whether refresh `k`'s callbacks run: the main thread free before the next refresh comes —
     *  they run as it frees, a late start (`refresh`). */
    free: (k: number) => state.busy < (k + 1) * REFRESH - 1e-9,
    /** The loop's images whose work the played device still runs as refresh `k`'s callbacks
     *  begin. */
    inFlight: (k: number) => stillRunning(shots, Math.max(k * REFRESH, state.busy)),
    /** Refresh `k` played, its submits as `watchSubmits` heard them, the frame it drew: its
     *  callbacks begun at the refresh, or as the main thread freed after it; what they put on the
     *  canvas handed at its update, what the task after it put at the next refresh's. */
    refresh(k: number, { update, ended, submits }: Refresh, drawn?: Drawn<T>) {
      const base = Math.max(k * REFRESH, state.busy),
        handed: Shot[] = [],
        later: Shot[] = [],
        shot = drawn && shotOf(k, k * REFRESH, drawn.gpu, drawn.lead, drawn.after, drawn.refresh)
      if (shot && drawn) {
        Object.assign(shot, { held: drawn.holds, cpuEnd: base + drawn.lead, due: drawn.due })
        shots.push(shot)
        infos.push(drawn.info)
        unsent.push(shot)
      }
      for (const submit of submits) {
        const at = base + submit.at,
          image = submit.main ? unsent.shift() : undefined,
          end = run(queue, at, image ? image.gpu : submit.took ? PRESENT_MS : 0)
        if (image)
          Object.assign(image, { workAt: at, workEnd: end, heldMs: Math.max(0, at - image.cpuEnd) })
        if (!submit.took) continue
        // The image the slot named, else the frame's own with its work, else the last again.
        const own = image !== undefined && image === shot && !drawn?.waits,
          target = dueOf(shots, submit.due) ?? (own ? image : state.last)
        if (!target) continue
        state.last = target
        if (put(queue, target, k, end)) (submit.later ? later : handed).push(target)
      }
      const ends = base + ended
      handOver(handed, base + update)
      handOver(later, ends, updateAfter(vsyncAt, ends, k))
      state.busy = ends
    },
  }
}

type Played<T> = ReturnType<typeof playQueue<T>>
/** What a frame drawn at a refresh is read with: the engine timer's last reading and its lead. */
type Read = { timer: number | null; lead: number }

/** The loop's frame drawn after the refresh's rendering update (`schedule/frameScheduler.ts`), in
 *  the task its callbacks posted: waited for a task at a time, each posted as the loop's is, while
 *  its image's date is set aside (`run.frameAfterUpdate`) — eight at most: a loop held meanwhile
 *  draws none and leaves the date (`session/interactive.ts`). */
async function drawnAfterUpdate(run: Run) {
  for (let turn = 0; turn < 8 && Number.isFinite(run.frameAfterUpdate ?? NaN); turn++) {
    const { port1, port2 } = new MessageChannel()
    await new Promise((done) => ((port1.onmessage = done), port2.postMessage(0)))
    port1.close()
  }
}

/**
 * Refresh `k` played: the loop's images in flight told as the played queue runs them (the device's
 * answers on that display), the page's display run with its submits heard — its callbacks, its
 * rendering update, the task the loop draws its frame in after it —, then the frame it drew
 * (`drawnOf`) placed by its GPU time — its work alone on the device, the timer's reading, else the
 * device's answer — and by whether its image waits for its slot or its frame holds its submit.
 */
export async function playRefresh<T extends Read & { gpu: number; answer: number }>(
  k: number,
  parts: {
    display: { refresh: (k: number) => void }
    watch: ReturnType<typeof watchSubmits>
    images: Played<T>
    runtime: WebgpuPagesRuntime | undefined
    device: GPUDevice | undefined
  },
  drawnOf: () => (Read & Omit<T, 'gpu' | 'answer'>) | undefined,
) {
  const { display, watch, images, runtime, device } = parts
  if (runtime) runtime.run.gpuFramesInFlight = images.inFlight(k)
  watch.begin()
  display.refresh(k)
  const update = watch.elapsed()
  if (runtime) await drawnAfterUpdate(runtime.run)
  const heard = watch.end(runtime?.run.gpuFramesInFlight ?? 0, update),
    drawn = drawnOf()
  if (!drawn || !device || !runtime) return images.refresh(k, heard)
  const { scale } = runtime.views.main,
    slot = {
      waits: awaitsSlot(runtime),
      due: runtime.run.presentDue,
      holds: holdsImage(runtime),
    },
    start = performance.now()
  await device.queue.onSubmittedWorkDone()
  const answer = performance.now() - start,
    gpu = drawn.timer ?? answer,
    composed = { after: scale.presentsAfter, refresh: scale.refreshMs },
    info = { ...drawn, gpu, answer } as unknown as T
  images.refresh(k, heard, { gpu, lead: drawn.lead, ...composed, ...slot, info })
}

/** The median of `values`, refused by name where there is none: a proof reads no number of no
 *  frame. */
function median(values: number[]) {
  const middle = quantileOf(values, 0.5)
  if (middle === undefined) throw new Error('no frame begun in the refreshes read: no median')
  return middle
}

/** What the played display shows of the frames begun at refreshes `[from, to)`, the run having
 *  played to refresh `last`: the rule's reading (`judge`), its breaks of (b), (c) and (d) at the
 *  frames' median GPU time, and the numbers a proof prints. */
export function ruleOf(shots: Shot[], from: number, to: number, last: number) {
  const vsyncs = Float64Array.from({ length: last + 64 }, (_, k) => k * REFRESH)
  showAll(shots, vsyncs)
  const j = judge(shots, vsyncs, from * REFRESH, to * REFRESH),
    begun = shots.filter((shot) => shot.k >= from && shot.k < to),
    gpu = median(begun.map((shot) => shot.gpu)),
    lead = median(begun.map((shot) => shot.lead))
  return {
    spacing: j.spacing,
    gpuMs: gpu,
    leadMs: lead,
    imagesPerSecond: j.rate,
    floor: SHARE_C * allowed(1000 / REFRESH, gpu),
    delays: Object.fromEntries(j.delays),
    intervals: Object.fromEntries(j.intervals),
    shows: shows(j),
    breaks: broken(j, 1000 / REFRESH, gpu),
    listed: underC(j, 1000 / REFRESH, gpu),
  }
}
