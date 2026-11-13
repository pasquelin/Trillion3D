// The frame loop's own code played on a display and one GPU queue that owe nothing to it
// (`paceGridQueue.fixture.ts`), for the pace grid: the kit's settled runtime (`settledRt`) and
// device, as the slot's units run them (`loop/holdPresent.test.ts`). At each tick the display gives
// — late as the main thread frees, none once it is busy past the next refresh —, the scheduler's
// calls: admission, pace and slot (`skipsWebgpuFrame`, `holdsWebgpuFrame`), then a frame — the
// entry's tick of the scale control (`countMainImage`, GPU timestamps), its target
// (`waitsForSlot`), the loop's submit (`sendImage`, `submitColorCopy`) once its CPU lead is spent.
// A frame costs what the load says, its GPU time filed as the engine's timer does at a fixed scale
// — one image in `READER_EVERY` and the next while the pace wants costs, a refresh after its work.
// Each canvas texture taken puts on the image the engine's slot names as it takes it (`named`).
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
import { traceBegin, traceFrame } from './paceGridTrace.fixture.ts'

/** The side of the images the loop draws, texels. */
const SIDE = 4
/** The images whose work may still run on the device, scanned back from the last drawn. */
const RECENT = 16

/** What frame `i`, begun at `t` ms, costs: its GPU time and its CPU lead, ms. */
export type Load = { gpu: (i: number, t: number) => number; lead: (i: number, t: number) => number }

/** The kit's device, its presenter and the display colour; the run the queue's submits and the
 *  canvas's takes are heard for. */
export type Stage = {
  device: GPUDevice
  presenter: ReturnType<typeof createGpuPresenter>
  image: GPUTexture
  heard: { sim?: Sim }
}

/** What a canvas texture taken puts on the canvas: an image the slot names, the frame's own image
 *  (`'own'`), or none the slot names (the last image again). */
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
  /** The GPU times the timer has read and not yet handed over, and when each lands, ms. */
  samples: { at: number; gpu: number }[]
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
    return dueOf(s, due)
  }
  const { presentDue } = s.rt.run
  return s.inFrame || !Number.isFinite(presentDue) ? 'own' : dueOf(s, presentDue)
}

/** The image whose slot was due at `due` ms: the oldest not yet on the canvas, else the last. */
function dueOf(s: Sim, due: number) {
  let last: Shot | undefined
  for (let i = Math.max(0, s.shots.length - RECENT); i < s.shots.length; i++) {
    const shot = s.shots[i]
    if (!(Math.abs(shot.due - due) <= 1e-6)) continue
    if (shot.presents === 0) return shot
    last = shot
  }
  return last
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
    if (frame.sampled) s.samples.push({ at: end + periodAt(s.vsyncs, clock.task), gpu: frame.gpu })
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
  showAll(s.shots, shown.vsyncs)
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
  Object.assign(rt.diag, { diagnosticFailure: (code: string) => void failures.push(code) })
  if (pacer) rt.views.main.scale = pacer
  // A run begins with its display written and on no canvas (`canvasRecord`'s `written`).
  stage.presenter.submitted(stage.image)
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
  s.owed = owedDue(rt)
  s.inFrame = false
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
  // frame's submit or at its slot, whose due the slot records (`presentDue`): the frame wrote the
  // display the canvas showed, which then holds no image known (`written`).
  s.stage.presenter.submitted(s.stage.image)
  rt.gpu.composedDisplay = s.stage.image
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
  pacer.noteCpu(shot.lead)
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
