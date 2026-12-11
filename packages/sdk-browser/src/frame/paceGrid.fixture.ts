// The frame loop's own code played on a display and one GPU queue that owe nothing to it
// (`paceGridQueue.fixture.ts`), for the pace grid, on the grid's stage (`paceGridStage.fixture.ts`):
// the kit's settled runtime (`settledRt`) and device, as the slot's units run them
// (`loop/holdPresent.test.ts`). At each tick the display gives — late as the main thread frees,
// none once it is busy past the next refresh —, the scheduler's calls: admission, pace and slot
// (`skipsWebgpuFrame`, `holdsWebgpuFrame`), then a frame — the entry's tick of the scale control
// (`countMainImage`, GPU timestamps), its target (`waitsForSlot`), the loop's submit (`sendImage`,
// `submitColorCopy`) once its CPU lead is spent. A frame costs what the load says, its GPU time
// filed as the engine's timer does at a fixed scale — one image in `READER_EVERY` and the next
// while the pace wants costs, a refresh after its work.
import { settledRt } from './loop/hold.fixture.ts'
import {
  drawsApartWebgpuFrame,
  holdsWebgpuFrame,
  skipsWebgpuFrame,
} from './loop/interactiveFrame.ts'
import { holdsImage, sendImage } from './loop/slot.ts'
import { waitsForSlot } from './render/encoder.ts'
import type { ScaleControl } from './scale/scaleControl.ts'
import { NO_TIMING } from './scale/dynamicResolution.ts'
import {
  answeredBy,
  createQueue,
  inFlight,
  RECENT,
  sampled,
  shotOf,
  showAll,
  type Display,
} from './paceGridQueue.fixture.ts'
import { owedDue, SIDE, type Load, type Sim, type Stage } from './paceGridStage.fixture.ts'
import { turns } from '../../../../tests/kit/turns.ts'

/** `load` played on `shown` through the loop, its pace the engine's own (the main view's scale
 *  control) or `pacer`'s. */
export async function play(stage: Stage, shown: Display, load: Load, pacer?: ScaleControl) {
  const s = simOn(stage, shown, load, pacer),
    timeline = { currentTime: 0 },
    previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    now = Object.getOwnPropertyDescriptor(performance, 'now')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  // The CPU clock is the model's: a send and an answer are dated where the queue places them.
  Object.defineProperty(performance, 'now', { configurable: true, value: () => s.clock.at })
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
    if (now) Object.defineProperty(performance, 'now', now)
    else Reflect.deleteProperty(performance, 'now')
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  showAll(s.shots, shown.vsyncs)
  // The device's answers the run's submits left (`countInFlight`) land on its own runtime.
  await turns(1)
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

/** The GPU times landed by `at` ms handed to the pace, as the timer's samples are (`observe`), each
 *  with whether its image was drawn as one of the pace's paced frames. */
function deliver(s: Sim, at: number) {
  while (s.samples.length > 0 && s.samples[0].at <= at) {
    const { gpu, paced } = s.samples.shift()!.frame
    s.pacer.observe(gpu, 1, false, NO_TIMING, NO_TIMING, paced)
  }
}

/** The loop's animation frame of refresh `k` at timestamp `ts`, run once the main thread is free at
 *  `now` ms: the device's answers so far (`gpuFramesInFlight`), the scheduler's skip and hold, the
 *  frame; what it put on the canvas handed over as it ends. */
function tick(s: Sim, k: number, ts: number, now: number) {
  const { rt, clock } = s
  clock.at = clock.busy = now
  clock.task = k
  rt.run.gpuFramesInFlight = inFlight(s.shots, now, s.load.answer)
  answeredBy(s.shots, now, s.load.answer ?? 0, rt.run.delay)
  s.owed = owedDue(rt)
  s.inFrame = false
  const waiting = rt.run.presentDue,
    missed = s.pacer.flight.missed,
    skips = skipsWebgpuFrame(rt)
  follow(s, waiting, missed)
  if (!skips && !holdsWebgpuFrame(rt)) {
    // The tick put a paced image on the canvas: its frame drawn in a task of its own, after it.
    if (drawsApartWebgpuFrame(rt)) handOver(s)
    frame(s, k, ts, now)
  }
  handOver(s)
}

/** The image waiting for its slot at `waiting` ms, its slot moved by the refreshes the main images
 *  missed since `missed` were counted (`loop/interactiveFrame.ts` `waitsForDevice`): its shot's due
 *  follows, so that its present is named for it (`paceGridStage.fixture.ts` `dueOf`) — named by the
 *  due its frame recorded, it was taken for none, the last image put on again in its place and it
 *  never shown. A tick that moves a slot puts none: the slot moves past it. */
function follow(s: Sim, waiting: number, missed: number) {
  const { flight, refreshMs } = s.pacer,
    by = (flight.missed - missed) * (refreshMs ?? Number.NaN)
  if (!(by > 0) || !Number.isFinite(waiting)) return
  for (let i = Math.max(0, s.shots.length - RECENT); i < s.shots.length; i++) {
    const shot = s.shots[i]
    if (shot.presents === 0 && Math.abs(shot.due - waiting) <= 1e-6) shot.due += by
  }
}

/** What the task put on the canvas handed over as it ends (`clock.busy`), shown from then. */
function handOver({ handed, clock }: Sim) {
  for (const shot of handed) shot.end = Math.max(shot.end, clock.busy)
  handed.length = 0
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
  shot.sampled = sampled(clock, i, pacer.pacing, pacer.timesEvery)
  shot.paced = pacer.paced
  shot.rising = pacer.rising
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
  pacer.noteCpu(shot.lead - (s.load.prologue ?? 0))
}
