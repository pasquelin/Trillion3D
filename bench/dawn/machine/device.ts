// The bench's GPU: Dawn in Node (`webgpu`, the WebGPU implementation Chrome runs) on the machine's
// own GPU, with no browser. Every command the engine gives it is counted per frame, and every pass
// is timed (`../passes/passTimer.ts`), at the GPU's full timestamp precision (Dawn's quantization off).
import { create, globals } from 'webgpu'
import { COUNTS, type CaptureGpu, type Counts } from '../capture/captureGpu.ts'
import { writeBitmap } from '../capture/imageCopy.ts'
import { guardMaps } from '../page/mapGuard.ts'
import { createPassTimer } from '../passes/passTimer.ts'
import { hookAfter, type Proto } from '../page/hook.ts'
import { installDissect, readSpec } from '../passes/dissectHooks.ts'
import { installWorkHooks } from '../passes/passWorkHooks.ts'
import { installPipelineNames, splitComputePass } from '../passes/splitDispatch.ts'
import { profiledAdapter } from '../report/profiles.ts'
import { guardLayouts } from './layoutGuard.ts'
import { countDeviceAnswers } from './deviceAnswers.ts'
import { pipelineLabel } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import {
  TIMED_APART,
  TIMED_ENCODER,
} from '../../../packages/sdk-browser/src/diagnostic/time/gpu/timedEncoder.ts'

const zero = () => Object.fromEntries(COUNTS.map((key) => [key, 0])) as Counts

/** A frame timer that times nothing (`BENCH_PASS_TIMER=off`): no window opened, no frame read. */
const closedTimer: CaptureGpu['timer'] = { open() {}, close: async () => null }

/** Counts every call of `name` on `proto` into `counts`, through `count`. */
function counted(proto: Proto, name: string, count: (args: unknown[], self: unknown) => void) {
  hookAfter(proto, name, (self, args) => count(args as unknown[], self))
}

/** Opens Dawn and installs its WebGPU globals (`navigator.gpu`, `GPUBufferUsage`, …) on this
 *  process, as a browser holds them, with what Dawn in Node lacks of a browser: an image copied to
 *  a texture (`../capture/imageCopy.ts`) and a buffer destroyed while it maps (`../page/mapGuard.ts`). What the bench
 *  and the GPU proofs run on. */
export function installDawn(): GPU {
  Object.assign(globalThis, globals)
  writeBitmap(GPUQueue.prototype)
  guardMaps(GPUBuffer.prototype)
  guardLayouts(GPUDevice.prototype as unknown as Proto)
  // A browser rounds GPU timestamps against timing attacks; a bench reads them whole.
  const gpu = create(['disable-dawn-features=timestamp_quantization'])
  Object.defineProperty(globalThis.navigator, 'gpu', { value: gpu, configurable: true })
  return gpu
}

/** Opens Dawn (`installDawn`) and returns the per-frame counts, the device the engine opens (once
 *  it does) and the adapter's name: all the page harness reads of it (`CaptureGpu`) and more. */
export function installGpu(profile: {
  limits: Record<string, number> | null
  featuresOff: readonly string[]
}) {
  const gpu = installDawn()
  const counts = zero()
  let quietNow = false,
    found: (device: GPUDevice) => void = () => {}
  const held: {
    /** Every device the engine opened (a probe may open one). */
    devices: GPUDevice[]
    /** The one whose queue took the last frame's commands — the one the frames wait for. */
    device: GPUDevice | null
    /** Resolves to it once the engine first submits to it. */
    ready: Promise<GPUDevice>
    adapter: string
    /** The features the hardware's adapter offers, sorted. */
    adapterFeatures: string[]
    /** The formats of the engine's temporal textures, by label without its index, as last made. */
    formats: Record<string, string>
  } = {
    devices: [],
    device: null,
    ready: new Promise((resolve) => (found = resolve)),
    adapter: '',
    adapterFeatures: [],
    formats: {},
  }
  const add = (key: keyof Counts, value = 1) => void (quietNow || (counts[key] += value))
  /** The labels of the programs (pipelines) the engine asked since the last `takeAsked`. */
  let asked: string[] = []
  /** Runs `work`, the bench's own commands (its calibration, timer, captures): no frame counts them. */
  const quiet = <T>(work: () => T): T => {
    const was = quietNow
    quietNow = true
    try {
      return work()
    } finally {
      quietNow = was
    }
  }
  const timer = createPassTimer(quiet)
  // BENCH_PASS_TIMER=off: the frames open no window of the bench's timer, so no pass carries its
  // timestamps and every frame reads no GPU time of its own (`null`), the engine's sampled time
  // alone. Its timestamps cut no command buffer — they ride on the passes the engine submits, and
  // its resolve is a submit of its own queued after the frame's (`passTimer.ts`) —, but each one
  // samples the GPU at a pass's bounds, which may order passes the device would overlap: the same
  // play without them says whether they change what the device does.
  const frameTimer = process.env.BENCH_PASS_TIMER === 'off' ? closedTimer : timer
  const g = globals as unknown as Record<string, { prototype: Proto }>
  // The answers the device owes, which a frame lets land before the next (`settleDevice`).
  const answers = countDeviceAnswers(g)
  counted(g.GPUQueue.prototype, 'submit', (_args, queue) => {
    if (quietNow) return
    add('submits')
    if (held.device?.queue !== queue) {
      held.device = held.devices.find((device) => device.queue === queue) ?? held.device
      if (held.device) found(held.device)
    }
  })
  counted(g.GPUQueue.prototype, 'writeBuffer', (a) => {
    const data = a[2] as ArrayBufferView | ArrayBuffer
    const unit = 'BYTES_PER_ELEMENT' in data ? (data.BYTES_PER_ELEMENT as number) : 1
    add('writes')
    add(
      'writtenBytes',
      a[4] !== undefined
        ? (a[4] as number) * unit
        : data.byteLength - ((a[3] as number) ?? 0) * unit,
    )
  })
  counted(g.GPUQueue.prototype, 'writeTexture', () => add('writes'))
  const encoder = g.GPUCommandEncoder.prototype
  // BENCH_SPLIT: each step of a compute run its own timed pass, on every frame (`gpuTimingDetail` does it on sampled frames).
  if (process.env.BENCH_SPLIT)
    for (const key of [TIMED_ENCODER, TIMED_APART])
      Object.defineProperty(encoder, key, { get: () => true, configurable: true })
  // BENCH_SPLIT_DISPATCH: every dispatch of a compute pass timed in a pass of its own (`splitDispatch.ts`).
  const splitDispatches = !!process.env.BENCH_SPLIT_DISPATCH
  if (splitDispatches) installPipelineNames(g)
  for (const [name, kind] of [
    ['beginRenderPass', 'render'],
    ['beginComputePass', 'compute'],
  ] as const) {
    const begin = encoder[name] as unknown as (this: GPUCommandEncoder, d?: unknown) => object
    encoder[name] = function (this: GPUCommandEncoder, ...args: unknown[]) {
      const descriptor = args[0] as GPURenderPassDescriptor | undefined
      if (quietNow) return begin.call(this, descriptor)
      add(kind === 'render' ? 'renderPasses' : 'computePasses')
      if (descriptor?.timestampWrites) add('timedPasses')
      const timed = (d?: GPURenderPassDescriptor | GPUComputePassDescriptor) => {
        const before = timer.size()
        const pass = begin.call(this, timer.wrap(kind, d, this.label))
        timer.watch(pass, timer.size() > before)
        return pass
      }
      const own = descriptor?.timestampWrites
      if (kind === 'compute' && splitDispatches && (!own || timer.isOpen())) {
        const label = descriptor?.label || this.label || '(compute pass)'
        if (!own)
          return splitComputePass(
            label,
            (piece) => timed({ ...descriptor, label: piece }) as GPUComputePassEncoder,
          )
        // A pass the engine times (every image of a steered render scale) is split as well, its
        // pieces the bench's, the engine's pair given their span where it reads it (`lend`).
        const { timestampWrites: _, ...untimed } = descriptor!
        return splitComputePass(
          label,
          (piece) => timed({ ...untimed, label: piece }) as GPUComputePassEncoder,
          (first, last) => timer.lend(own, first, last),
        )
      }
      return timed(descriptor)
    }
  }
  // The engine's read of the pairs a split lent (`lend`): where it resolves them, then copies them out.
  if (splitDispatches) {
    hookAfter(encoder, 'resolveQuerySet', (_self, a) => {
      const [set, first, count, into, offset] = a as unknown as [
        GPUQuerySet,
        number,
        number,
        GPUBuffer,
        number,
      ]
      if (!quietNow) timer.heardResolve(set, first, count, into, offset)
    })
    hookAfter(encoder, 'copyBufferToBuffer', (self, a) => {
      const [source, from, into, to, size] = a as unknown as [
        GPUBuffer,
        unknown,
        GPUBuffer,
        number,
        number,
      ]
      // The engine's form names both offsets; the short one (`source, destination, size`) none.
      if (!quietNow && typeof from === 'number')
        timer.heardCopy(self as GPUCommandEncoder, source, from, into, to, size)
    })
  }
  installWorkHooks(g, timer.recordOf)
  installDissect(g, readSpec(process.env.TRILLION3D_DISSECT), timer.labelOf)
  for (const copy of [
    'copyBufferToBuffer',
    'copyBufferToTexture',
    'copyTextureToBuffer',
    'copyTextureToTexture',
  ])
    counted(encoder, copy, () => add('copies'))
  counted(encoder, 'clearBuffer', (a) => {
    add('clears')
    add(
      'clearedBytes',
      (a[2] as number | undefined) ?? (a[0] as GPUBuffer).size - ((a[1] as number) ?? 0),
    )
  })
  const device = g.GPUDevice.prototype
  counted(
    device,
    'createBuffer',
    (a) => (add('buffersMade'), add('bufferBytesMade', (a[0] as GPUBufferDescriptor).size)),
  )
  counted(device, 'createTexture', (a) => {
    add('texturesMade')
    const { label, format } = a[0] as GPUTextureDescriptor
    if (!quietNow && label?.startsWith('Trillion3D TAA '))
      held.formats[label.replace(/ \d+$/, '')] = format
  })
  counted(device, 'createBindGroup', () => add('bindGroupsMade'))
  // A render bundle is recorded on the frame its inputs moved, replayed by the others.
  counted(device, 'createRenderBundleEncoder', () => add('bundlesMade'))
  for (const make of [
    'createRenderPipeline',
    'createComputePipeline',
    'createRenderPipelineAsync',
    'createComputePipelineAsync',
  ])
    counted(device, make, (a) => {
      if (quietNow) return
      add('pipelinesMade')
      asked.push(pipelineLabel(a[0] as object))
    })
  const requestAdapter = gpu.requestAdapter.bind(gpu)
  gpu.requestAdapter = async (options?: GPURequestAdapterOptions) => {
    const adapter = await requestAdapter(options)
    if (!adapter) return adapter
    held.adapter = adapter.info.description || `${adapter.info.vendor} ${adapter.info.architecture}`
    held.adapterFeatures = [...adapter.features].sort()
    return profiledAdapter(adapter, profile.limits, profile.featuresOff, (device) =>
      held.devices.push(device),
    )
  }
  return {
    counts,
    held,
    timer: frameTimer,
    quiet,
    /** The answers the device owes now: programs compiled aside, maps, work done. */
    answers,
    /** This frame's counts, and the next frame's start from zero. */
    take(): Counts {
      const taken = zero()
      for (const key of COUNTS) {
        taken[key] = counts[key]
        counts[key] = 0
      }
      return taken
    },
    /** The labels of the programs this frame asked (`pipelineLabel`), and the next frame's start
     *  from none. */
    takeAsked() {
      const taken = asked
      asked = []
      return taken
    },
  } satisfies CaptureGpu
}

export type BenchGpu = ReturnType<typeof installGpu>
