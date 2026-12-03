import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import type { DenoiseGpu } from './denoiseGpu.ts'
import type { DenoiseKernel } from './denoisePipelines.ts'

/** The fields of the uniform every denoiser kernel reads (`DnParams`), the ones a pass leaves out being 0. */
export interface DenoiseParams {
  mip: number
  patchId: number
  patchCount: number
  metric: number
  flags: number
  iteration: number
  kappa: number
  eta: number
  alpha: number
  cutoff: number
}

/** The parameters a dispatch starts from: the ones its kernel reads are written over them (`DenoisePasses.params`). */
function clearParams(params: DenoiseParams) {
  params.mip = params.patchId = params.metric = params.flags = params.iteration = 0
  params.patchCount = 1
  params.kappa = params.eta = params.alpha = params.cutoff = 0
}

/** The sets of resources a slot's group is kept for: the ping-pong's image, the denoised frame the last image showed and the variance
 *  map worked on each take turns, not always together — a denoise at some images only —, so a slot binds one of four sets. */
const GROUP_DEPTH = 4

/** The slot of the parameters a dispatch binds, the resources it binds after it and its group: kept by the slot, made again where a
 *  resource moved. */
interface SlotGroup {
  readonly params: GPUBufferBinding & { buffer: GPUBuffer; offset: number }
  readonly deps: unknown[]
  readonly group: ReturnType<typeof createCachedGroup>
}

/**
 * THE DENOISER'S DISPATCHES of one image, in one compute pass, kept from image to image (`reset`): each (`run`) takes the next slot of
 * the parameters' buffer, writes there what `params` holds, binds the slot and the resources `bind` named — its group kept by the slot
 * and made again only where a resource moved, the order of the dispatches of an image being the next's —, and dispatches over the
 * `width` by `height` (by `depth`) pixels in groups of 8 by 8. The parameters are written to the buffer once, at `finish`, before the
 * commands run.
 */
export class DenoisePasses {
  /** The parameters of the next dispatch, cleared after each. */
  readonly params: DenoiseParams = {
    mip: 0,
    patchId: 0,
    patchCount: 1,
    metric: 0,
    flags: 0,
    iteration: 0,
    kappa: 0,
    eta: 0,
    alpha: 0,
    cutoff: 0,
  }
  /** The resources of the next dispatch, at bindings 1, 2, …: written in place by `bind`, the first
   *  `boundCount` of them — emptied by `length = 0`, the list gave its store back and the next bind
   *  made one, at each dispatch. */
  private readonly bound: GPUBindingResource[] = []
  private boundCount = 0
  private readonly slotGroups: SlotGroup[] = []
  private slot = 0
  private pass: GPUComputePassEncoder | undefined
  private device!: GPUDevice
  private encoder!: GPUCommandEncoder
  private dgpu!: DenoiseGpu
  private exposure = 1
  /** The parameters' words as integers and as floats, each slot written in place: those of the denoiser's words. */
  private words: ArrayBuffer | undefined
  private ints!: Uint32Array
  private floats!: Float32Array
  /** The slot whose group is being made, read by `entries`. */
  private making!: SlotGroup
  private readonly entries = (): GPUBindGroupEntry[] => {
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: this.making.params }]
    for (let at = 0; at < this.boundCount; at++)
      entries.push({ binding: at + 1, resource: this.bound[at]! })
    return entries
  }

  /** The dispatches of an image on `encoder`, over the denoiser `dgpu`, at the exposure `exposure`: from the first slot. */
  reset(device: GPUDevice, encoder: GPUCommandEncoder, dgpu: DenoiseGpu, exposure: number) {
    this.device = device
    this.encoder = encoder
    this.dgpu = dgpu
    this.exposure = exposure
    this.slot = 0
    this.pass = undefined
    if (this.words !== dgpu.words) {
      this.words = dgpu.words
      const { u, f } = wordViews(dgpu.words)
      this.ints = u
      this.floats = f
    }
    clearParams(this.params)
    this.boundCount = 0
  }

  /** The resources of the next dispatch, at bindings 1, 2, … in order. */
  bind(
    a: GPUBindingResource,
    b?: GPUBindingResource,
    c?: GPUBindingResource,
    d?: GPUBindingResource,
    e?: GPUBindingResource,
    f?: GPUBindingResource,
  ) {
    const { bound } = this
    let n = 0
    bound[n++] = a
    if (b) bound[n++] = b
    if (c) bound[n++] = c
    if (d) bound[n++] = d
    if (e) bound[n++] = e
    if (f) bound[n++] = f
    this.boundCount = n
  }

  /** Dispatches `kernel` over the parameters and the resources set since the last. */
  run(kernel: DenoiseKernel, width: number, height: number, depth = 1) {
    const { dgpu, params } = this
    if (this.slot >= dgpu.slots) throw new RangeError('the denoiser ran out of parameter slots')
    const index = this.slot++
    const at = index * dgpu.slotBytes
    // A slot's stride is a multiple of 256 bytes (`slotBytesOf`): its first word is a whole index.
    const word = at / 4
    const { ints, floats } = this
    ints[word] = dgpu.size[0]
    ints[word + 1] = dgpu.size[1]
    ints[word + 2] = params.mip
    ints[word + 3] = params.patchId
    ints[word + 4] = params.patchCount
    ints[word + 5] = params.metric
    ints[word + 6] = params.flags
    ints[word + 7] = params.iteration
    floats[word + 8] = this.exposure
    floats[word + 9] = params.kappa
    floats[word + 10] = params.eta
    floats[word + 11] = params.alpha
    floats[word + 12] = params.cutoff
    clearParams(params)
    const pipeline = kernel.pipeline.get()
    if (!pipeline) return
    const pass = (this.pass ??= this.encoder.beginComputePass(PASS))
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, this.groupOf(kernel, index, at))
    pass.dispatchWorkgroups(ceilDiv(width, 8), ceilDiv(height, 8), depth)
  }

  /** The group of the dispatch at slot `index`: the slot's parameters at `at` and the resources bound, kept while they stand. */
  private groupOf(kernel: DenoiseKernel, index: number, at: number) {
    const slot = (this.slotGroups[index] ??= {
      params: { buffer: this.dgpu.params, offset: at, size: 64 },
      deps: [],
      group: createCachedGroup(GROUP_DEPTH),
    })
    slot.params.buffer = this.dgpu.params
    slot.params.offset = at
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each dispatch.
    const { deps } = slot,
      count = 2 + this.boundCount
    deps[0] = slot.params.buffer
    deps[1] = at
    for (let k = 0; k < this.boundCount; k++) deps[2 + k] = this.bound[k]
    if (deps.length !== count) deps.length = count
    this.making = slot
    return slot.group(this.device, kernel.layout, deps, this.entries)
  }

  /** Ends the pass and writes the parameters the dispatches read. */
  finish() {
    if (!this.pass) return
    this.pass.end()
    this.device.queue.writeBuffer(
      this.dgpu.params,
      0,
      this.dgpu.words,
      0,
      this.slot * this.dgpu.slotBytes,
    )
  }
}

/** The denoiser's compute pass. */
const PASS: GPUComputePassDescriptor = { label: 'Trillion3D path tracer denoiser' }
