// The pace grid's stage (`paceGrid.fixture.ts`): the kit's device and its presenter on a canvas
// whose every texture taken is named, its queue heard — each submit's work run on the grid's queue
// (`paceGridQueue.fixture.ts`) for its frame's cost, each canvas texture taken putting on the image
// the engine's slot names as it takes it (`named`) —, and the run's record a play keeps (`Sim`).
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createGpuPresenter } from '../gpu/core/presentation.ts'
import { pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import type { settledRt } from './loop/hold.fixture.ts'
import type { ScaleControl } from './scale/scaleControl.ts'
import {
  periodAt,
  PRESENT_MS,
  put,
  RECENT,
  run,
  type createQueue,
  type Shot,
} from './paceGridQueue.fixture.ts'
import { attachmentUsage } from '../gpu/core/attachmentTexture.ts'

/** The side of the images the loop draws, texels. */
export const SIDE = 4

/** What frame `i`, begun at `t` ms, costs: its GPU time and its CPU lead, ms; what the device
 *  runs each image past the GPU time its timer reads (`untimed`, ms, none by default): work no
 *  timestamp covers, which the pace reads nothing of; and how long after an image's work ends the
 *  device's answer that it ran comes through the browser (`answer`, ms, at once by default), the
 *  image on the device for the loop till then (`gpuFramesInFlight`); and how much of each lead is
 *  the page's own script before the engine's frame (`prologue`, ms, none by default: its world's
 *  step, `beforeFrame`), which the engine's CPU time leaves out. */
export type Load = {
  gpu: (i: number, t: number) => number
  lead: (i: number, t: number) => number
  untimed?: number
  answer?: number
  prologue?: number
}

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

/** A play's run on the stage (`paceGrid.fixture.ts` `play`). */
export type Sim = {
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
  const usage = attachmentUsage() | GPUTextureUsage.COPY_SRC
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
export const owedDue = ({ run }: Sim['rt']) => run.owed?.due ?? NaN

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
  const end = run(
    s.queue,
    clock.at,
    frame ? frame.gpu + (s.load.untimed ?? 0) : took ? PRESENT_MS : 0,
  )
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
