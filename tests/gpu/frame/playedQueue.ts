// The display the device proofs play (`vehicleCadencePage.ts`), as the pace grid models one
// (`packages/sdk-browser/src/frame/paceGridQueue.fixture.ts`): one GPU queue running each submit's
// work in submit order, each canvas texture taken shown at the first refresh after its task once
// its work has ended. Fed with what the page and the device really did — each submit at the time
// the page made it, from its refresh's callbacks' start (the real CPU lead, never the engine's
// reading of it), each canvas texture taken between two submits, each frame's GPU time as the
// device timed it —, never with the engine's own idea of when an image shows: a submit after which
// the loop's images in flight rose is a frame's work, the frames' in draw order; a canvas texture
// taken carries the image the engine's slot names as it takes it — the owed image its release has
// just cleared (`loop/slot.ts` `release`), else the image whose slot is due (`presentDue`) —, or
// the frame's own with its work, never the oldest waiting.
import {
  createQueue,
  PRESENT_MS,
  put,
  run,
  shotOf,
  showAll,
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

/** A submit of one refresh: ms after its callbacks began, whether a canvas texture was taken since
 *  the submit before and the slot's due it was named for (`named`, NaN: none named), and the
 *  loop's images in flight before it. */
type Submit = { at: number; took: boolean; due: number; inflight: number }
/** A refresh's submits, each a frame's work where the images in flight rose after it (`main`), the
 *  time its callbacks ended at (`handed`: what they put on the canvas handed over then) and the
 *  time its work on the main thread took, a frame drawn apart after them included, ms. */
type Refresh = { ended: number; handed: number; submits: (Submit & { main: boolean })[] }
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
    /** The device's queue given back as it was found. */
    restore: () => void (queue.submit = submit),
    /** The refresh's work ended, `after` images in flight, its callbacks at `handed` ms. */
    end: (after: number, handed: number): Refresh => ({
      ended: performance.now() - at.start,
      handed,
      submits: log.map((entry, i) => ({
        ...entry,
        main: (log[i + 1]?.inflight ?? after) > entry.inflight,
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

/** The event loop's turns a frame drawn apart from its tick is waited for at most. */
const APART_TURNS = 16
/** The images scanned back for the one a slot names. */
const RECENT = 16

/** The image whose slot was due at `due` ms: the oldest of `shots` not yet on the canvas, else the
 *  last; none for a due no image has. */
function dueOf(shots: readonly Shot[], due: number) {
  let last: Shot | undefined
  for (let i = Math.max(0, shots.length - RECENT); i < shots.length; i++) {
    const shot = shots[i]
    if (!(Math.abs(shot.due - due) <= 1e-6)) continue
    if (shot.presents === 0) return shot
    last = shot
  }
  return last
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
    inFlight(k: number) {
      const now = Math.max(k * REFRESH, state.busy)
      return shots.filter((shot) => shot.workAt < now && shot.workEnd > now).length
    },
    /** Refresh `k` played, its submits as `watchSubmits` heard them, the frame it drew: its
     *  callbacks begun at the refresh, or as the main thread freed after it. */
    refresh(k: number, { ended, handed: over, submits }: Refresh, drawn?: Drawn<T>) {
      const base = Math.max(k * REFRESH, state.busy),
        handed: Shot[] = [],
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
        if (put(queue, target, k, end)) handed.push(target)
      }
      for (const target of handed) target.end = Math.max(target.end, base + over)
      state.busy = base + ended
    },
  }
}

type Played<T> = ReturnType<typeof playQueue<T>>
/** What a frame drawn at a refresh is read with: the engine timer's last reading and its lead. */
type Read = { timer: number | null; lead: number }

/**
 * Refresh `k` played: the loop's images in flight told as the played queue runs them (the device's
 * answers on that display), the page's display run with its submits heard, then the frame it drew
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
  const handed = watch.elapsed()
  // A tick that put an image on the canvas draws its frame in a task of its own, once the rendering
  // update after the callbacks showed that image (`frameScheduler.ts` `framesApart`): waited for.
  for (let turn = 0; turn < APART_TURNS && runtime?.run.slotPut && !drawnOf(); turn++)
    await new Promise((done) => setImmediate(done))
  const heard = watch.end(runtime?.run.gpuFramesInFlight ?? 0, handed),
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
