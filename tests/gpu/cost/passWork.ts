// What a frame dispatched and drew, by pass and program (#1598): each dispatch's workgroups and each
// draw's vertices times instances, read from the calls the engine makes — an indirect call's from
// its arguments as the frame left them, read back once the frame is done. The bench's work hooks
// (`bench/dawn/passes/passWorkHooks.ts`) leave an indirect call unsized, and what a pass does where
// there is nothing to do is mostly indirect: a list it walks, a count it armed.
//
// Installed on the WebGPU prototypes before a world opens (`watchWork`): a buffer that carries
// indirect arguments is made readable by a copy (`COPY_SRC` added to its usage, which changes
// nothing it does), and a compute pipeline is named by its label, its module's and its entry point
// — the engine labels its modules, few of its pipelines. A render bundle's draws are not read.

/** One kind of a frame's work: a pass's dispatches of one program, or its draws of one program. */
export interface Work {
  readonly pass: string
  readonly program: string
  readonly kind: 'dispatch' | 'draw'
  /** The calls made. */
  calls: number
  /** The workgroups dispatched, or the vertices drawn times their instances. */
  size: number
}

/** An indirect call's arguments: where they lie, and their words (3 a dispatch's, 4 a draw's, 5 an
 *  indexed draw's: the size is the product of the first three of a dispatch, of the first two of a draw). */
type Arguments = { work: Work; buffer: GPUBuffer; offset: number; words: 3 | 4 | 5 }

/** A label without the session tag the engine's handle ends it with (`gpu/core/sessionHandle.ts`). */
const untagged = (label: string | undefined) => (label ?? '').replace(/\s*@t3d:\d+$/, '')

/** A compute pipeline's name: its label, its module's, its entry point. */
const programOf = ({ label, compute }: GPUComputePipelineDescriptor) =>
  [untagged(label), untagged(compute.module.label), compute.entryPoint ?? '']
    .filter(Boolean)
    .join(' ')

type Methods = Record<string, (...args: never[]) => unknown>

/** `method` of `target` made to call `note` with its arguments first. */
function around(target: object, method: string, note: (...args: never[]) => unknown) {
  const methods = target as Methods
  const call = methods[method]!.bind(target)
  methods[method] = (...args: never[]) => (note(...args), call(...args))
}

/** The watch: `begin` a frame, draw it, `end` it on the device once drawn — its work, by pass,
 *  program and kind —; `restore` gives the prototypes back. */
export function watchWork() {
  const device = GPUDevice.prototype
  const encoder = GPUCommandEncoder.prototype
  const saved = {
    createBuffer: device.createBuffer,
    createComputePipeline: device.createComputePipeline,
    createComputePipelineAsync: device.createComputePipelineAsync,
    beginComputePass: encoder.beginComputePass,
    beginRenderPass: encoder.beginRenderPass,
  }
  const programs = new WeakMap<object, string>()
  const pending: Arguments[] = []
  let frame: Map<string, Work> | null = null

  const add = (pass: string, program: string, kind: Work['kind'], size: number) => {
    if (!frame) return undefined
    const key = `${pass}\u0000${program}\u0000${kind}`
    let work = frame.get(key)
    if (!work) frame.set(key, (work = { pass, program, kind, calls: 0, size: 0 }))
    work.calls++
    work.size += size
    return work
  }
  const later = (
    pass: string,
    program: string,
    kind: Work['kind'],
    at: Omit<Arguments, 'work'>,
  ) => {
    const work = add(pass, program, kind, 0)
    if (work) pending.push({ work, ...at })
  }
  const follow = <P extends GPUComputePassEncoder | GPURenderPassEncoder>(
    pass: P,
    label: string,
  ) => {
    let program = ''
    around(pass, 'setPipeline', (pipeline: GPUObjectBase) => {
      program = programs.get(pipeline) ?? untagged(pipeline.label)
    })
    const indirect =
      (kind: Work['kind'], words: Arguments['words']) => (buffer: GPUBuffer, offset: number) =>
        later(label, program, kind, { buffer, offset, words })
    if ('dispatchWorkgroups' in pass) {
      around(pass, 'dispatchWorkgroups', (x: number, y = 1, z = 1) =>
        add(label, program, 'dispatch', x * y * z),
      )
      around(pass, 'dispatchWorkgroupsIndirect', indirect('dispatch', 3))
    } else {
      const drawn = (count: number, instances = 1) => add(label, program, 'draw', count * instances)
      around(pass, 'draw', drawn)
      around(pass, 'drawIndexed', drawn)
      around(pass, 'drawIndirect', indirect('draw', 4))
      around(pass, 'drawIndexedIndirect', indirect('draw', 5))
    }
    return pass
  }

  device.createBuffer = function (this: GPUDevice, descriptor: GPUBufferDescriptor) {
    if (!(descriptor.usage & GPUBufferUsage.INDIRECT))
      return saved.createBuffer.call(this, descriptor)
    const usage = descriptor.usage | GPUBufferUsage.COPY_SRC
    return saved.createBuffer.call(this, { ...descriptor, usage })
  }
  device.createComputePipeline = function (this: GPUDevice, descriptor) {
    const made = saved.createComputePipeline.call(this, descriptor)
    programs.set(made, programOf(descriptor))
    return made
  }
  device.createComputePipelineAsync = async function (this: GPUDevice, descriptor) {
    const made = await saved.createComputePipelineAsync.call(this, descriptor)
    programs.set(made, programOf(descriptor))
    return made
  }
  encoder.beginComputePass = function (this: GPUCommandEncoder, descriptor) {
    return follow(saved.beginComputePass.call(this, descriptor), untagged(descriptor?.label))
  }
  encoder.beginRenderPass = function (this: GPUCommandEncoder, descriptor) {
    return follow(saved.beginRenderPass.call(this, descriptor), untagged(descriptor.label))
  }

  /** Each indirect call of the frame sized from its arguments, read back on `gpu`. */
  async function sizeIndirect(gpu: GPUDevice) {
    if (!pending.length) return
    const stride = 20
    const out = gpu.createBuffer({
      size: pending.length * stride,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    // A copy the device refuses (a buffer the engine let go) is a device error: the proof's page
    // errors hold it.
    const copies = gpu.createCommandEncoder()
    pending.forEach(({ buffer, offset, words }, k) =>
      copies.copyBufferToBuffer(buffer, offset, out, k * stride, words * 4),
    )
    gpu.queue.submit([copies.finish()])
    await out.mapAsync(GPUMapMode.READ)
    const words = new Uint32Array(out.getMappedRange())
    pending.forEach(({ work, words: count }, k) => {
      const [a = 0, b = 0, c = 0] = words.subarray((k * stride) / 4)
      work.size += count === 3 ? a * b * c : a * b
    })
    out.unmap()
    out.destroy()
    pending.length = 0
  }

  return {
    /** Counts the work encoded from now on, a frame's. */
    begin() {
      frame = new Map()
      pending.length = 0
    },
    /** The frame's work once `gpu` has done it, its indirect calls sized; the count stops. */
    async end(gpu: GPUDevice): Promise<Work[]> {
      const counted = frame ? [...frame.values()] : []
      frame = null
      await gpu.queue.onSubmittedWorkDone()
      await sizeIndirect(gpu)
      return counted
    },
    restore() {
      Object.assign(device, {
        createBuffer: saved.createBuffer,
        createComputePipeline: saved.createComputePipeline,
        createComputePipelineAsync: saved.createComputePipelineAsync,
      })
      Object.assign(encoder, {
        beginComputePass: saved.beginComputePass,
        beginRenderPass: saved.beginRenderPass,
      })
    },
  }
}

/** What `watchWork` answers. */
export type WorkWatch = ReturnType<typeof watchWork>
