// What a frame dispatched and drew, by pass and program (#1598): each dispatch's workgroups and each
// draw's vertices times instances, read from the calls the engine makes — an indirect call's from
// its arguments as the frame left them, read back once the frame is done. The bench's work hooks
// (`bench/dawn/passes/passWorkHooks.ts`) leave an indirect call unsized, and what a pass does where
// there is nothing to do is mostly indirect: a list it walks, a count it armed.
//
// Installed on the WebGPU prototypes before a world opens (`watchWork`), through the bench's one way
// to wrap a WebGPU call (`hookAfter`, `bench/dawn/page/hook.ts`): a buffer that carries indirect
// arguments is made readable by a copy (`COPY_SRC` added to its usage, which changes nothing it
// does), and a compute pipeline is named by its label, its module's and its entry point — the
// engine labels its modules, few of its pipelines. A render bundle's draws are not read. A step of
// a run of compute passes (`ComputeRun`) is counted under its own label: the run merges it into the
// pass an earlier step opened on an image no timer samples, and gives it a pass of its own on a
// sampled one, so the label of the pass alone would make one kind of work two keys by the timing.
import { hookAfter, onMade, type Proto } from '../../../bench/dawn/page/hook.ts'
import { ComputeRun } from '../../../packages/sdk-browser/src/gpu/core/lazyComputePass.ts'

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

/** A kind of work's key: its pass, its program, its kind. */
export const workKey = ({ pass, program, kind }: Pick<Work, 'pass' | 'program' | 'kind'>) =>
  `${pass}\u0000${program}\u0000${kind}`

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

/** What a wrapped call runs after it (`hookAfter`). */
type Hook = Parameters<typeof hookAfter>[2]

/** The prototype of the WebGPU global `name`, as the hooks see it. */
const prototypeOf = (name: string) =>
  (globalThis as unknown as Record<string, { prototype: Proto }>)[name]!.prototype

/** The watch: `begin` a frame, draw it, `end` it on the device once drawn — its work, by pass,
 *  program and kind —; `restore` gives the prototypes back. */
export function watchWork() {
  const programs = new WeakMap<object, string>()
  /** Each pass begun: its label, and the program it set last. */
  const passes = new WeakMap<object, { label: string; program: string }>()
  const pending: Arguments[] = []
  let frame: Map<string, Work> | null = null
  /** What gives each wrapped method back. */
  const restores: (() => void)[] = []

  /** `name` of `proto` made to call `hook` after it (`hookAfter`), given back by `restore`. */
  const wrap = (proto: Proto, name: string, hook: Hook) => {
    const original = proto[name]!
    restores.push(() => (proto[name] = original))
    hookAfter(proto, name, hook)
  }
  /** `name` of the prototype of the WebGPU global `global` wrapped (`wrap`). */
  const after = (global: string, name: string, hook: Hook) => wrap(prototypeOf(global), name, hook)
  /** A call of `kind` and `size` the pass `self` encodes, counted in the frame's work. */
  const add = (self: object, kind: Work['kind'], size: number) => {
    const pass = passes.get(self)
    if (!frame || !pass) return undefined
    const named = { pass: pass.label, program: pass.program, kind }
    const key = workKey(named)
    let work = frame.get(key)
    if (!work) frame.set(key, (work = { ...named, calls: 0, size: 0 }))
    work.calls++
    work.size += size
    return work
  }
  /** An indirect call of `kind`, its arguments `words` long: sized once the frame is done. */
  const indirect =
    (kind: Work['kind'], words: Arguments['words']) => (self: object, args: never[]) => {
      const [buffer, offset] = args as unknown as [GPUBuffer, number]
      const work = add(self, kind, 0)
      if (work) pending.push({ work, buffer, offset, words })
    }

  // A buffer that carries indirect arguments made readable by a copy: its usage changed before
  // the call, which `hookAfter`, run after it, cannot do.
  const device = GPUDevice.prototype
  const createBuffer = device.createBuffer
  restores.push(() => (device.createBuffer = createBuffer))
  device.createBuffer = function (this: GPUDevice, descriptor: GPUBufferDescriptor) {
    if (!(descriptor.usage & GPUBufferUsage.INDIRECT)) return createBuffer.call(this, descriptor)
    const usage = descriptor.usage | GPUBufferUsage.COPY_SRC
    return createBuffer.call(this, { ...descriptor, usage })
  }
  const named: Hook = (_device, [descriptor], made) =>
    onMade(made, (pipeline) =>
      programs.set(pipeline, programOf(descriptor as GPUComputePipelineDescriptor)),
    )
  after('GPUDevice', 'createComputePipeline', named)
  after('GPUDevice', 'createComputePipelineAsync', named)
  const begun: Hook = (_encoder, [descriptor], made) => {
    const label = untagged((descriptor as GPUObjectDescriptorBase | undefined)?.label)
    passes.set(made as object, { label, program: '' })
  }
  after('GPUCommandEncoder', 'beginComputePass', begun)
  after('GPUCommandEncoder', 'beginRenderPass', begun)
  // The step's label on the pass the run gives it, merged or its own.
  wrap(ComputeRun.prototype as unknown as Proto, 'pass', (_run, [descriptor], open) => {
    const pass = passes.get(open as object)
    if (pass) pass.label = untagged((descriptor as GPUComputePassDescriptor).label)
  })
  for (const kind of ['GPUComputePassEncoder', 'GPURenderPassEncoder'])
    after(kind, 'setPipeline', (self, [pipeline]) => {
      const pass = passes.get(self)
      if (pass)
        pass.program =
          programs.get(pipeline as object) ?? untagged((pipeline as GPUObjectBase).label)
    })
  after('GPUComputePassEncoder', 'dispatchWorkgroups', (self, args) => {
    const [x = 0, y = 1, z = 1] = args as unknown as (number | undefined)[]
    add(self, 'dispatch', x * y * z)
  })
  after('GPUComputePassEncoder', 'dispatchWorkgroupsIndirect', indirect('dispatch', 3))
  const drawn: Hook = (self, args) => {
    const [count = 0, instances = 1] = args as unknown as (number | undefined)[]
    add(self, 'draw', count * instances)
  }
  after('GPURenderPassEncoder', 'draw', drawn)
  after('GPURenderPassEncoder', 'drawIndexed', drawn)
  after('GPURenderPassEncoder', 'drawIndirect', indirect('draw', 4))
  after('GPURenderPassEncoder', 'drawIndexedIndirect', indirect('draw', 5))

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
      for (const restore of restores) restore()
    },
  }
}

/** What `watchWork` answers. */
export type WorkWatch = ReturnType<typeof watchWork>
