// The display the device proofs play (`vehicleCadencePage.ts`), as the pace grid models one
// (`packages/sdk-browser/src/frame/paceGridQueue.fixture.ts`): one GPU queue running each submit's
// work in submit order, each canvas texture taken shown at the first refresh after its task once
// its work has ended. Fed with what the page and the device really did — each submit at the time
// the page made it, from its refresh's callbacks' start (the real CPU lead, never the engine's
// reading of it), each canvas texture taken between two submits, each frame's GPU time as the
// device timed it —, never with the engine's own idea of its slot or of its held submit: a submit
// after which the loop's images in flight rose is a frame's work, the frames' in draw order.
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
 *  the submit before, and the loop's images in flight before it. */
type Submit = { at: number; took: boolean; inflight: number }
/** A refresh's submits, each a frame's work where the images in flight rose after it (`main`), and
 *  the time its callbacks took, ms. */
type Refresh = { ended: number; submits: (Submit & { main: boolean })[] }

/** The device's submits and the canvas's takes as the page makes them, refresh by refresh; the
 *  images in flight read by `inflight`. */
export function watchSubmits(device: GPUDevice, canvas: HTMLCanvasElement, inflight: () => number) {
  const log: Submit[] = [],
    at = { start: 0, took: false },
    { queue } = device,
    submit = queue.submit.bind(queue)
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    log.push({ at: performance.now() - at.start, took: at.took, inflight: inflight() })
    at.took = false
    return submit(buffers)
  }
  const context = canvas.getContext('webgpu')!,
    take = context.getCurrentTexture.bind(context)
  context.getCurrentTexture = () => {
    at.took = true
    return take()
  }
  return {
    /** A refresh's callbacks begin. */
    begin() {
      log.length = 0
      at.start = performance.now()
      at.took = false
    },
    /** The ms since the refresh's callbacks began. */
    elapsed: () => performance.now() - at.start,
    /** The refresh's callbacks ended, `after` images in flight. */
    end: (after: number): Refresh => ({
      ended: performance.now() - at.start,
      submits: log.map((entry, i) => ({
        ...entry,
        main: (log[i + 1]?.inflight ?? after) > entry.inflight,
      })),
    }),
  }
}

/** A frame drawn at a refresh: its GPU time and its CPU lead (its encode's end from its refresh),
 *  ms; the pace's `presentsAfter` and refresh as it was composed; whether its image waits for its
 *  slot (`awaitsSlot`) and whether its frame holds its submit; what the proof reads of it. */
type Drawn<T> = {
  gpu: number
  lead: number
  after: number
  refresh: number | null
  waits: boolean
  holds: boolean
  info: T
}

/** The played display: its images (`shots`, with what the proof read of each, `infos`). */
export function playQueue<T>() {
  const queue = createQueue(),
    shots: Shot[] = [],
    infos: T[] = [],
    unsent: Shot[] = [],
    waiting: Shot[] = [],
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
    refresh(k: number, { ended, submits }: Refresh, drawn?: Drawn<T>) {
      const base = Math.max(k * REFRESH, state.busy),
        handed: Shot[] = [],
        shot = drawn && shotOf(k, k * REFRESH, drawn.gpu, drawn.lead, drawn.after, drawn.refresh)
      if (shot && drawn) {
        Object.assign(shot, { held: drawn.holds, cpuEnd: base + drawn.lead })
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
        const own = image !== undefined && image === shot && !drawn?.waits
        if (own) waiting.length = 0
        const target = own ? image : (waiting.shift() ?? state.last)
        if (!target) continue
        state.last = target
        if (put(queue, target, k, end)) handed.push(target)
      }
      if (shot && drawn?.waits) waiting.push(shot)
      for (const target of handed) target.end = Math.max(target.end, base + ended)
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
  const heard = watch.end(runtime?.run.gpuFramesInFlight ?? 0),
    drawn = drawnOf()
  if (!drawn || !device || !runtime) return images.refresh(k, heard)
  const { scale } = runtime.views.main,
    slot = { waits: awaitsSlot(runtime), holds: holdsImage(runtime) },
    start = performance.now()
  await device.queue.onSubmittedWorkDone()
  const answer = performance.now() - start,
    gpu = drawn.timer ?? answer,
    composed = { after: scale.presentsAfter, refresh: scale.refreshMs },
    info = { ...drawn, gpu, answer } as unknown as T
  images.refresh(k, heard, { gpu, lead: drawn.lead, ...composed, ...slot, info })
}

/** The median of `values`. */
const median = (values: number[]) => quantileOf(values, 0.5)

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
