// The frame loop's own code played on a display and one GPU queue that owe nothing to it
// (`paceGridQueue.fixture.ts`), for the pace grid (`paceGrid*.test.ts`): a runtime reduced to what
// the loop reads (`loop/hold.fixture.ts` `settledRt`) on the kit's device, presenting into a canvas
// that counts the textures taken from it, as the slot's own units run it
// (`loop/holdPresent.test.ts`). At each tick the display gives — as the main thread frees where it
// is still busy, its timestamp the refresh's; none where it is busy past the next refresh —, the
// loop runs as the scheduler calls it: its admission, its pace and its slot (`loop/interactiveFrame.ts`
// `skipsWebgpuFrame`, `holdsWebgpuFrame`), then a frame — the image's entry ticks the main view's
// scale control as `countMainImage` does on a device with GPU timestamps, its composition asks its
// target (`render/encoder.ts` `waitsForSlot`), and its submit is the loop's (`loop/slot.ts`
// `sendImage`, `render/encoder.ts` `submitColorCopy`) once the main thread has spent the load's
// CPU lead. The scene is none: a frame costs what the load says, its GPU time filed through the
// scale control as the engine's timer does at a fixed scale — one image in `READER_EVERY` and the
// one after it, while the pace wants costs (`prepare/timing.ts`, `ScaleControl.pacing`), a refresh
// after its work ended (the readback mapped).
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { READER_EVERY } from '../diagnostic/time/gpu/cadence.ts'
import { createGpuPresenter } from '../gpu/core/presentation.ts'
import { pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { settledRt } from './loop/hold.fixture.ts'
import { holdsWebgpuFrame, skipsWebgpuFrame } from './loop/interactiveFrame.ts'
import { holdsImage, sendImage } from './loop/slot.ts'
import { waitsForSlot } from './render/encoder.ts'
import type { ScaleControl } from './scale/scaleControl.ts'
import {
  createQueue,
  periodAt,
  PRESENT_MS,
  put,
  run,
  shotOf,
  showAll,
  type Display,
  type Shot,
} from './paceGridQueue.fixture.ts'

/** The side of the images the loop draws, texels. */
const SIDE = 4
/** The images whose work may still run on the device, scanned back from the last drawn. */
const RECENT = 16

/** What the loop asks of the main view's scale control; a pacer that is not the engine's answers
 *  the same calls (`paceGridRows.fixture.ts`). */
export type Pacer = Pick<
  ScaleControl,
  'skips' | 'tick' | 'presentsAfter' | 'refreshMs' | 'pacing' | 'drew' | 'noteCpu' | 'observe'
>

/** What frame `i`, begun at `t` ms, costs: its GPU time and its CPU lead, ms. */
export type Load = { gpu: (i: number, t: number) => number; lead: (i: number, t: number) => number }

/** The kit's device, its presenter, the display colour and the canvas textures taken; the run the
 *  queue's submits are heard for. */
export type Stage = {
  device: GPUDevice
  presenter: ReturnType<typeof createGpuPresenter>
  image: GPUTexture
  taken: { count: number }
  heard: { sim?: Sim }
}

type Sim = {
  rt: ReturnType<typeof settledRt>
  stage: Stage
  pacer: Pacer
  load: Load
  shots: Shot[]
  /** The images composed for their slot, not yet on the canvas, oldest first. */
  waiting: Shot[]
  /** The frame each command buffer was finished from. */
  tags: WeakMap<GPUCommandBuffer, Shot>
  queue: ReturnType<typeof createQueue>
  /** The GPU times the timer has read and not yet handed over, and when each lands, ms. */
  samples: { at: number; gpu: number }[]
  /** The images put on the canvas in the task under way. */
  handed: Shot[]
  vsyncs: Float64Array
  failures: string[]
  /** The model's time of the submit under way and its refresh's task; when the main thread is
   *  free; the canvas textures counted; the last image sampled and the last put on the canvas. */
  clock: { at: number; task: number; busy: number; seen: number; sampled: number; last?: Shot }
}

/** A run played: every image drawn, the display's refreshes, what the engine reported failing. */
type Played = { shots: Shot[]; vsyncs: Float64Array; failures: string[] }

/** The kit's device with a presenter on a counting canvas, its program compiled, the display colour
 *  made, and its queue heard. */
export async function createStage(): Promise<Stage> {
  installGpuGlobals()
  const { device } = fakeDevice(),
    taken = { count: 0 },
    heard: Stage['heard'] = {}
  const take = () => {
    taken.count++
    return { createView: () => ({}) }
  }
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: take }
  const canvas = { width: SIDE, height: SIDE, getContext: () => context } as unknown
  const presenter = createGpuPresenter(device, canvas as HTMLCanvasElement)
  await pipelinesSettled(device)
  const usage =
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC
  const image = device.createTexture({ size: [SIDE, SIDE], format: 'rgba8unorm', usage })
  const submit = device.queue.submit.bind(device.queue)
  device.queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    const list = Array.from(buffers)
    if (heard.sim) heardSubmit(heard.sim, list)
    submit(list)
  }
  return { device, presenter, image, taken, heard }
}

/** A submit the queue takes: a frame's work where one of its buffers is a frame's, its own image
 *  on the canvas with it where a canvas texture was taken since the last submit; else a present on
 *  its own, the image waiting first put on the canvas — or, none waiting, the last put again. */
function heardSubmit(s: Sim, buffers: readonly GPUCommandBuffer[]) {
  const { clock } = s,
    took = s.stage.taken.count > clock.seen
  clock.seen = s.stage.taken.count
  let frame: Shot | undefined
  for (const buffer of buffers) frame = s.tags.get(buffer) ?? frame
  const end = run(s.queue, clock.at, frame ? frame.gpu : took ? PRESENT_MS : 0)
  if (frame) {
    frame.workAt = clock.at
    frame.workEnd = end
    frame.heldMs = clock.at - frame.cpuEnd
    if (frame.sampled) s.samples.push({ at: end + periodAt(s.vsyncs, clock.task), gpu: frame.gpu })
  }
  if (!took) return
  // An image taking the canvas with its own submit leaves every older one waiting unshown.
  if (frame) s.waiting.length = 0
  const shot = frame ?? s.waiting.shift() ?? clock.last
  if (!shot) return
  clock.last = shot
  if (put(s.queue, shot, clock.task, end)) s.handed.push(shot)
}

/** `load` played on `shown` through the loop, its pace the engine's own (the main view's scale
 *  control) or `pacer`. */
export async function play(stage: Stage, shown: Display, load: Load, pacer?: Pacer) {
  const s = simOn(stage, shown, load, pacer),
    timeline = { currentTime: 0 },
    previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  stage.heard.sim = s
  try {
    for (let k = 0; k < shown.vsyncs.length; k++) {
      deliver(s, shown.vsyncs[k])
      const ticks = shown.ticks[k]
      for (let again = 0; again < ticks.length; again++) {
        // The main thread still busy at the refresh: its animation frame runs as the thread frees,
        // its timestamp the refresh's — a late start —, or not at all once the next refresh came.
        const now = Math.max(ticks[again], s.clock.busy)
        if (again === 0 && now >= (shown.vsyncs[k + 1] ?? Infinity) - 1e-9) break
        timeline.currentTime = ticks[again]
        tick(s, k, ticks[again], now)
      }
    }
  } finally {
    stage.heard.sim = undefined
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  showAll(s.shots, shown.vsyncs)
  // The device's answers the run's submits left (`countInFlight`) land on its own runtime.
  await new Promise((done) => setImmediate(done))
  return { shots: s.shots, vsyncs: shown.vsyncs, failures: s.failures } satisfies Played
}

/** A run on `stage`: a settled runtime of its own presenting through the stage's presenter. */
function simOn(stage: Stage, shown: Display, load: Load, pacer?: Pacer): Sim {
  const rt = settledRt(),
    failures: string[] = []
  Object.assign(rt.gpu, {
    device: stage.device,
    presenter: stage.presenter,
    displayTexture: stage.image,
  })
  rt.run.imageRevision = 1
  Object.assign(rt.diag, { diagnosticFailure: (code: string) => void failures.push(code) })
  if (pacer) rt.views.main.scale = pacer as unknown as ScaleControl
  stage.presenter.forget()
  const clock = { at: 0, task: 0, busy: -Infinity, seen: stage.taken.count, sampled: -Infinity }
  return {
    rt,
    stage,
    pacer: rt.views.main.scale as Pacer,
    load,
    shots: [],
    waiting: [],
    tags: new WeakMap(),
    queue: createQueue(),
    samples: [],
    handed: [],
    vsyncs: shown.vsyncs,
    failures,
    clock,
  }
}

/** The GPU times landed by `at` ms handed to the pace, as the timer's samples are (`observe`). */
function deliver(s: Sim, at: number) {
  while (s.samples.length > 0 && s.samples[0].at <= at)
    s.pacer.observe(s.samples.shift()!.gpu, 1, false)
}

/** The loop's animation frame of refresh `k` at timestamp `ts`, run once the main thread is free at
 *  `now` ms: the device's answers so far (`gpuFramesInFlight`), the scheduler's skip and hold, the
 *  frame; what it put on the canvas handed over as it ends. */
function tick(s: Sim, k: number, ts: number, now: number) {
  const { rt, clock } = s
  clock.at = clock.busy = now
  clock.task = k
  rt.run.gpuFramesInFlight = inFlight(s.shots, now)
  if (!skipsWebgpuFrame(rt) && !holdsWebgpuFrame(rt)) frame(s, k, ts, now)
  for (const shot of s.handed) shot.end = Math.max(shot.end, clock.busy)
  s.handed.length = 0
}

/** The loop's images whose work was submitted before `now` ms and still runs. */
function inFlight(shots: readonly Shot[], now: number) {
  let n = 0
  for (let i = shots.length - 1; i >= 0 && i >= shots.length - RECENT; i--)
    if (shots[i].workAt < now && shots[i].workEnd > now) n++
  return n
}

/** A frame drawn at refresh `k`, timestamp `ts`, begun at `now` ms on the main thread. */
function frame(s: Sim, k: number, ts: number, now: number) {
  const { rt, pacer, clock } = s,
    { device } = s.stage,
    i = s.shots.length
  pacer.tick(ts, true, false)
  const shot = shotOf(k, ts, s.load.gpu(i, ts), s.load.lead(i, ts), 0, null)
  shot.after = pacer.presentsAfter
  shot.refresh = pacer.refreshMs
  shot.sampled = sampled(s, i)
  s.shots.push(shot)
  // Its composition: a display colour the canvas does not hold yet, put on the canvas with the
  // frame's submit or at its slot.
  s.stage.presenter.forget()
  rt.gpu.composedDisplay = s.stage.image
  const slot = waitsForSlot(rt)
  if (slot) s.waiting.push(shot)
  const encoder = device.createCommandEncoder(),
    finish = encoder.finish.bind(encoder)
  encoder.finish = (descriptor?: GPUCommandBufferDescriptor) => {
    const buffer = finish(descriptor)
    s.tags.set(buffer, shot)
    return buffer
  }
  rt.timing.frameEncoder = encoder
  clock.at = clock.busy = shot.cpuEnd = now + shot.lead
  sendImage(rt, device, encoder, SIDE, SIDE, slot)
  shot.held = holdsImage(rt)
  pacer.drew(1, false)
  pacer.noteCpu(shot.lead)
}

/** Whether image `i` is sampled: while the pace wants costs, `READER_EVERY` images after the last
 *  sampled, or the one right after it (`diagnostic/time/gpu/admission.ts`). */
function sampled(s: Sim, i: number) {
  if (!s.pacer.pacing) return false
  if (i - s.clock.sampled >= READER_EVERY) {
    s.clock.sampled = i
    return true
  }
  return i === s.clock.sampled + 1
}
