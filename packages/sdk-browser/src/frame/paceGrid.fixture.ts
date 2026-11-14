// The frame loop's own code on a display and one GPU queue that owe nothing to it, in the
// browser's order (`paceGridQueue.fixture.ts`), for the pace grid: the kit's settled runtime and
// device. At each tick the display gives — late as the main thread frees, none once it is busy past
// the next refresh —, the scheduler's calls, then a frame: the scale control's tick, its target
// (`waitsForSlot`), its submit (`sendImage`) once its script is spent. Its GPU time is filed as the
// engine's timer does — one image in `READER_EVERY` and the next while the pace wants costs, a
// refresh after its work. Each canvas texture taken puts on the image the slot names (`named`).
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { READER_EVERY } from '../diagnostic/time/gpu/cadence.ts'
import { createGpuPresenter } from '../gpu/core/presentation.ts'
import { pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { settledRt } from './loop/hold.fixture.ts'
import { accountOf, deviceTimed } from './loop/deviceAccount.ts'
import { holdsImage, sendImage } from './loop/slot.ts'
import { beginTimingFrame } from './prepare/timing.ts'
import { waitsForSlot } from './render/encoder.ts'
import type { ScaleControl } from './scale/scaleControl.ts'
import { NO_TIMING } from './scale/dynamicResolution.ts'
import {
  createQueue,
  dueOf,
  handOver,
  inFlight,
  periodAt,
  PRESENT_MS,
  put,
  run,
  shotOf,
  showAll,
  tickInOrder,
  updateAfter,
  type Display,
  type Shot,
} from './paceGridQueue.fixture.ts'
import { traceBegin, traceFrame } from './paceGridTrace.fixture.ts'

/** The side of the images the loop draws, texels. */
const SIDE = 4

/** What frame `i`, begun at `t` ms, costs: its GPU time and its script, ms; and what every tick's
 *  callbacks past the loop's and the rendering update cost the main thread (`update`, ms, none
 *  by default) — before the frame drawn after that update, after the frame drawn in its tick. */
export type Load = {
  gpu: (i: number, t: number) => number
  lead: (i: number, t: number) => number
  update?: number
}

/** The kit's device, its presenter, the display colour; the run its submits are heard for. */
export type Stage = {
  device: GPUDevice
  presenter: ReturnType<typeof createGpuPresenter>
  image: GPUTexture
  heard: { sim?: Sim }
}

/** What a canvas texture taken puts on: an image the slot names, the frame's own, or none named. */
type Taken = Shot | 'own' | undefined

type Sim = {
  rt: ReturnType<typeof settledRt>
  stage: Stage
  pacer: ScaleControl
  load: Load
  shots: Shot[]
  /** The frame each command buffer was finished from. */
  tags: WeakMap<GPUCommandBuffer, Shot>
  queue: ReturnType<typeof createQueue>
  /** The canvas textures taken since the last submit, each named (`named`). */
  takes: Taken[]
  /** The owed image's due as the phase began (`OwedImage.due`), NaN once its present was heard;
   *  whether the phase is a frame's (its submit) or a tick's (its slot). */
  owed: number
  inFrame: boolean
  /** The images whose GPU time the timer read and has not handed over, and when each lands, ms. */
  samples: { at: number; frame: Shot }[]
  /** The images put on the canvas in the task under way. */
  handed: Shot[]
  vsyncs: Float64Array
  failures: string[]
  /** The model's time of the submit under way and its refresh's task; when the main thread is
   *  free; the last image sampled and the last put on the canvas. */
  clock: { at: number; task: number; busy: number; sampled: number; last?: Shot }
}

/** The kit's device with a presenter on a canvas whose every take is named, its program compiled,
 *  the display colour made, and its queue heard. */
export async function createStage(): Promise<Stage> {
  installGpuGlobals()
  const { device } = fakeDevice(),
    heard: Stage['heard'] = {}
  const take = () => {
    if (heard.sim) heard.sim.takes.push(named(heard.sim))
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
  return { device, presenter, image, heard }
}

/** The owed image's due on the engine's slot record, NaN with none owed. */
const owedDue = ({ run }: Sim['rt']) => run.owed?.due ?? NaN

/** The image the slot names for a canvas texture taken now: the owed image whose record the slot
 *  has just cleared to present it (`release`), else at a tick the image whose slot is due
 *  (`presentDue`, cleared after its present), else the frame's own (its submit takes the canvas). */
function named(s: Sim): Taken {
  if (Number.isFinite(s.owed) && owedDue(s.rt) !== s.owed) {
    const due = s.owed
    s.owed = NaN
    return dueOf(s.shots, due)
  }
  const { presentDue } = s.rt.run
  return s.inFrame || !Number.isFinite(presentDue) ? 'own' : dueOf(s.shots, presentDue)
}

/** A submit the queue takes: a frame's work where one of its buffers is a frame's; where a canvas
 *  texture was taken since the last submit, the image it was named for put on the canvas — the
 *  frame's own with its work, or one the slot named —, the last again where none was named. */
function heardSubmit(s: Sim, buffers: readonly GPUCommandBuffer[]) {
  const { clock } = s,
    took = s.takes.length > 0,
    name = s.takes[s.takes.length - 1]
  s.takes.length = 0
  let frame: Shot | undefined
  for (const buffer of buffers) frame = s.tags.get(buffer) ?? frame
  const end = run(s.queue, clock.at, frame ? frame.gpu : took ? PRESENT_MS : 0)
  if (frame) {
    frame.workAt = clock.at
    frame.workEnd = end
    frame.heldMs = clock.at - frame.cpuEnd
    if (frame.sampled) s.samples.push({ at: end + periodAt(s.vsyncs, clock.task), frame })
  }
  if (!took) return
  const shot = (name === 'own' ? frame : name) ?? clock.last
  if (!shot) return
  clock.last = shot
  if (put(s.queue, shot, clock.task, end)) s.handed.push(shot)
}

/** `load` played on `shown` through the loop, its pace the engine's own (the main view's scale
 *  control, traced: `paceGridTrace.fixture.ts`) or `pacer`'s. */
export async function play(stage: Stage, shown: Display, load: Load, pacer?: ScaleControl) {
  traceBegin(!pacer)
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
  showAll(s.shots, shown.vsyncs, shown.shows)
  // The device's answers the run's submits left (`countInFlight`) land on its own runtime.
  await new Promise((done) => setImmediate(done))
  return { shots: s.shots, vsyncs: shown.vsyncs, failures: s.failures }
}

/** A run on `stage`: a settled runtime of its own presenting through the stage's presenter. */
function simOn(stage: Stage, shown: Display, load: Load, pacer?: ScaleControl): Sim {
  const rt = settledRt(),
    failures: string[] = []
  Object.assign(rt.gpu, {
    device: stage.device,
    presenter: stage.presenter,
    displayTexture: stage.image,
  })
  rt.run.imageRevision = 1
  // The timer's rounds from the first: a frame's own (`beginTimingFrame`), told with its sample.
  rt.timing.round = 0
  Object.assign(rt.diag, { diagnosticFailure: (code: string) => void failures.push(code) })
  if (pacer) rt.views.main.scale = pacer
  return {
    rt,
    stage,
    pacer: rt.views.main.scale,
    load,
    shots: [],
    tags: new WeakMap(),
    queue: createQueue(),
    takes: [],
    owed: NaN,
    inFrame: false,
    samples: [],
    handed: [],
    vsyncs: shown.vsyncs,
    failures,
    clock: { at: 0, task: 0, busy: -Infinity, sampled: -Infinity },
  }
}

/** The GPU times landed by `at` ms, told the device's account and the pace (`feedScale`), each
 *  with whether its image was drawn as one of the pace's paced frames. */
function deliver(s: Sim, at: number) {
  while (s.samples.length > 0 && s.samples[0].at <= at) {
    const { gpu, round, paced } = s.samples.shift()!.frame
    deviceTimed(accountOf(s.rt.run), round, gpu)
    s.pacer.observe(gpu, 1, false, NO_TIMING, NO_TIMING, paced)
  }
}

/** Refresh `k`'s tick at timestamp `ts`, run once the main thread is free at `now` ms, in the
 *  browser's order (`tickInOrder`; `Load.update` after the frame in it, before one after it). */
function tick(s: Sim, k: number, ts: number, now: number) {
  const { rt, clock } = s,
    update = { after: false, ms: s.load.update ?? 0 },
    vsyncAt = (refresh: number) => s.vsyncs[refresh] ?? Infinity
  clock.at = clock.busy = now
  clock.task = k
  rt.run.gpuFramesInFlight = inFlight(s.shots, now)
  s.owed = owedDue(rt)
  s.inFrame = false
  const updated = () => {
    handOver(s.handed, (clock.busy += update.ms))
    update.after = true
  }
  tickInOrder(rt, updated, () => frame(s, k, ts, clock.busy, update.after))
  if (!update.after) clock.busy += update.ms
  handOver(s.handed, clock.busy, update.after ? updateAfter(vsyncAt, clock.busy, k) : k)
}

/** Refresh `k`'s frame, timestamp `ts`, its script begun at `now` ms; `posted` after the update. */
function frame(s: Sim, k: number, ts: number, now: number, posted: boolean) {
  const { rt, pacer, clock } = s,
    { device } = s.stage,
    i = s.shots.length
  pacer.tick(ts, true, false)
  beginTimingFrame(rt)
  const shot = shotOf(k, ts, s.load.gpu(i, ts), s.load.lead(i, ts), 0, null)
  shot.after = pacer.presentsAfter
  shot.refresh = pacer.refreshMs
  shot.sampled = sampled(s, i)
  shot.round = rt.timing.round
  shot.posted = posted
  shot.paced = pacer.paced
  s.shots.push(shot)
  // Its composition, for the display colour as the frame's own compose writes it: the display's
  // state once submitted (`displaySubmitted`), the canvas then no longer known to hold the image
  // before — put on the canvas with the frame's submit or at its slot, whose due the slot records
  // (`presentDue`).
  rt.gpu.composingDisplay = s.stage.image
  const slot = waitsForSlot(rt)
  if (slot) shot.due = rt.run.presentDue
  const encoder = device.createCommandEncoder(),
    finish = encoder.finish.bind(encoder)
  encoder.finish = (descriptor?: GPUCommandBufferDescriptor) => {
    const buffer = finish(descriptor)
    s.tags.set(buffer, shot)
    return buffer
  }
  rt.timing.frameEncoder = encoder
  clock.at = clock.busy = shot.cpuEnd = now + shot.lead
  s.owed = owedDue(rt)
  s.inFrame = true
  sendImage(rt, device, encoder, SIDE, SIDE, slot)
  shot.held = holdsImage(rt)
  pacer.drew(1, false)
  // Its lead from its tick to its script's end, as the loop files it (`schedule/render.ts`).
  pacer.noteCpu(shot.cpuEnd - ts)
  traceFrame(pacer, shot)
}

/** Whether image `i` is sampled: while the pace wants costs, `READER_EVERY` images after the last
 *  sampled, or the one right after it (`diagnostic/time/gpu/admission.ts`) — every one while the
 *  pace asks it (`timesEvery`, `prepare/timing.ts`). */
function sampled(s: Sim, i: number) {
  if (!s.pacer.pacing) return false
  if (s.pacer.timesEvery || i - s.clock.sampled >= READER_EVERY) {
    s.clock.sampled = i
    return true
  }
  return i === s.clock.sampled + 1
}
