/**
 * The compiler's GPU in the page (`asset-compiler-rust/src/hlod/flatten/gpu/backend/host.rs`): the
 * `trillion3d_gpu` calls served on a WebGPU device of the host worker. Every object is a handle;
 * every call is made as it comes, so the device sees the calls of every thread in the order they
 * came. A submission arrives whole, its copies and passes recorded by the module (`COPY`,
 * `DISPATCH`). What the device ends later — a submission, a mapping — is queued as a ticket the
 * next poll hands over, a failed mapping's reason with it.
 *
 * The error scopes are each thread's, as wgpu's are: a call that makes or submits while its thread
 * holds scopes runs inside the device's own three, and an error they catch goes to the innermost
 * scope of its kind the thread holds; a thread's pop waits until every call it made before is
 * filed. An error no scope of the thread catches — its call made outside any — is the device's
 * uncaught error and loses it, as an uncaught error ends a native compile. A pipeline compiles off
 * the thread, as every pipeline of the engine does: its thread waits for the answer, and a refusal
 * — which WebGPU gives the promise, not a scope — is filed as a scope would file it.
 */
import { uint64FromWords } from '../../../../math/src/scalar/uint64.ts'
import type { Answer } from './mailbox.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** The top bit of a ticket a poll writes for a mapping that failed. */
const FAILED = 0x8000_0000
/** The reason of a call made before the device was opened. */
const NEVER_OPENED = 'the GPU was never opened'
/** What a poll answers once the device is lost. */
const LOST = 0xffff_ffff
/** The device's scopes, in the order a thread pushes them (out of memory, internal, validation),
 *  as the module's `push_scopes` does. */
const FILTERS: GPUErrorFilter[] = ['out-of-memory', 'internal', 'validation']
/** The bindings' kinds, in the order the module names them. */
const BINDINGS: GPUBufferBindingType[] = ['uniform', 'read-only-storage', 'storage']
/** A recorded copy: its kind, the two buffers, then the two offsets and the size, each 64-bit as
 *  two words, low first. */
const COPY = 0
const COPY_WORDS = 9
/** A recorded pass: its kind, its pipeline, its bind group and its workgroups. */
const DISPATCH_WORDS = 4

/** The kinds of scope that catch an internal error and a refusal of the device's own (`guarded`),
 *  their places in `FILTERS`. */
const INTERNAL = 1
const VALIDATION = 2

/** The three scopes a thread pushes at once (`push_scopes`), one per filter in `FILTERS`' order:
 *  the first error each caught. Pushed together, the innermost scope of every kind is in the top
 *  group. */
type Group = (string | null)[]

/** A thread's groups of scopes, innermost last, the filing of its last call, its last reason. */
interface ThreadScopes {
  groups: Group[]
  filed: Promise<void>
  reason: string
}

/** What the device ended since the last poll: a ticket, and the reason of a failed mapping. */
interface Ended {
  ticket: number
  reason?: string
}

/** The device and what the calls share. */
interface Gpu {
  memory: () => ArrayBufferLike
  device: GPUDevice | null
  lost: string | null
  handles: Map<number, unknown>
  ended: Ended[]
  threads: Map<number, ThreadScopes>
  next: number
}

/** One `trillion3d_gpu` call: its arguments as the module passed them, and the calling thread. */
export type GpuCall = (args: (number | bigint)[], thread: number) => Answer

/** The kind of scope that catches `error`, its place in `FILTERS`. */
const kindOf = (error: GPUError) =>
  error instanceof GPUOutOfMemoryError
    ? 0
    : error instanceof GPUInternalError
      ? INTERNAL
      : VALIDATION

const held = <T>(gpu: Gpu, handle: number | bigint) => gpu.handles.get(Number(handle)) as T

/** The scopes of `thread`, made the first time. */
function scopesOf(gpu: Gpu, thread: number) {
  let found = gpu.threads.get(thread)
  if (!found)
    gpu.threads.set(thread, (found = { groups: [], filed: Promise.resolve(), reason: '' }))
  return found
}

/** The text of `length` bytes at `at` in the module's memory. */
const text = (gpu: Gpu, at: number | bigint, length: number | bigint) =>
  decoder.decode(new Uint8Array(gpu.memory(), Number(at), Number(length)).slice())

/** The `count` words at `at` in the module's memory, read in the call: the thread waits meanwhile. */
const words = (gpu: Gpu, at: number | bigint, count: number | bigint) =>
  new Uint32Array(gpu.memory(), Number(at), Number(count))

/** `reason` kept as `thread`'s last: the failure's answer, 1. */
function fail(gpu: Gpu, thread: number, reason: string) {
  scopesOf(gpu, thread).reason = reason
  return 1
}

/** An error of `kind` the device raised for a thread's call, filed in `group` — the innermost
 *  scopes the thread held at the call —; none, the device is lost. */
function file(gpu: Gpu, group: Group | undefined, kind: number, message: string) {
  if (!group) lose(gpu, `an error no scope caught: ${message}`)
  else group[kind] ??= message
}

/** The device lost through `reason`, once: what a later poll answers. */
const lose = (gpu: Gpu, reason: string) => void (gpu.lost ??= reason)

/**
 * `run` made for `thread`. Inside a group of the thread's scopes, it runs inside the device's own
 * three, what they catch filed in the group the thread held when it made the call — not the one it
 * holds once the device answers; the device's pops settle in order, so the filing of the last one
 * follows every one before. Outside any group, what it raises is the device's uncaught error,
 * which loses it (`open`). A call the device refuses outright (a descriptor of the wrong shape),
 * or a read of its arguments that fails, is a validation error: `run`'s answer is then none.
 */
function guarded<T>(gpu: Gpu, thread: number, run: (device: GPUDevice) => T): T | undefined {
  const device = gpu.device
  if (!device) {
    fail(gpu, thread, NEVER_OPENED)
    return undefined
  }
  const scopes = scopesOf(gpu, thread)
  const group = scopes.groups.at(-1)
  if (group) for (const filter of FILTERS) device.pushErrorScope(filter)
  try {
    return run(device)
  } catch (error) {
    file(gpu, group, VALIDATION, String(error))
    return undefined
  } finally {
    if (group) {
      const filed = (error: GPUError | null) => {
        if (error) file(gpu, group, kindOf(error), error.message)
      }
      const unpopped = (error: unknown) => lose(gpu, `an error scope did not pop: ${error}`)
      for (let k = 0; k < FILTERS.length; k++)
        scopes.filed = device.popErrorScope().then(filed, unpopped)
    }
  }
}

/** What `run` makes for `thread`, inside the scopes, kept: its new handle, or 0 — no object — when
 *  the device refused it, its error filed. */
const made = (gpu: Gpu, thread: number, run: (device: GPUDevice) => unknown) =>
  handleOf(gpu, guarded(gpu, thread, run))

/** `object` kept under a new handle; none, 0. */
function handleOf(gpu: Gpu, object: unknown) {
  if (object === undefined) return 0
  const handle = gpu.next++
  gpu.handles.set(handle, object)
  return handle
}

/** What `run` makes for `thread` off the thread, as `made` makes it: a refusal its promise gives
 *  (a `GPUPipelineError`, `internal` or else a validation one) filed in the group of scopes the
 *  thread held at the call, before the thread is answered — its pop comes after. */
async function madeLater(gpu: Gpu, thread: number, run: (device: GPUDevice) => Promise<unknown>) {
  const group = scopesOf(gpu, thread).groups.at(-1)
  try {
    return handleOf(gpu, await guarded(gpu, thread, run))
  } catch (error) {
    const kind =
      (error as { reason?: string } | null)?.reason === 'internal' ? INTERNAL : VALIDATION
    file(gpu, group, kind, String(error))
    return 0
  }
}

/**
 * The `trillion3d_gpu` calls, the module's memory read through `memory`, the reasons a thread's
 * failed call gave kept for its `reason` call.
 */
export function gpuHost(memory: () => ArrayBufferLike): Record<string, GpuServed> {
  const gpu: Gpu = {
    memory,
    device: null,
    lost: null,
    handles: new Map(),
    ended: [],
    threads: new Map(),
    next: 1,
  }
  return served(gpu, { ...deviceCalls(gpu), ...objectCalls(gpu), ...workCalls(gpu) })
}

/** One `trillion3d_gpu` call as the host serves it, and what it answers when it fails outside the
 *  device — it throws, or its promise rejects (`serveMailboxes`). */
export interface GpuServed {
  call: GpuCall
  failure: number
}

/** What a call answers when it fails so, by the module's reading (`host/imports.rs`): a failure
 *  (1), the device lost, else none (0: no object, no length, no ticket). */
const FAILED_ANSWER: Record<string, number> = { open: 1, read: 1, pop_scopes: 1, poll: LOST }

/** `calls` served, each with its failure (`FAILED_ANSWER`); the reason of one that fails kept as
 *  its thread's, which the module reads next (`reason`). */
function served(gpu: Gpu, calls: Record<string, GpuCall>): Record<string, GpuServed> {
  const kept = (thread: number, error: unknown): never => {
    fail(gpu, thread, errorText(error))
    throw error
  }
  const out: Record<string, GpuServed> = {}
  for (const [name, call] of Object.entries(calls))
    out[name] = {
      failure: FAILED_ANSWER[name] ?? 0,
      call: (args, thread) => {
        try {
          const answer = call(args, thread)
          return typeof answer === 'number' ? answer : answer.catch((e) => kept(thread, e))
        } catch (error) {
          return kept(thread, error)
        }
      },
    }
  return out
}

/** The tickets `gpu` ended, written at `at`, `cap` at most: stopped after a failed mapping, whose
 *  reason becomes the thread's. How many were written. */
function pollTickets(gpu: Gpu, thread: number, at: number, cap: number) {
  const out = new Uint32Array(gpu.memory(), at, cap)
  let count = 0
  while (count < cap && count < gpu.ended.length) {
    const { ticket, reason } = gpu.ended[count]
    out[count++] = reason === undefined ? ticket : (ticket | FAILED) >>> 0
    if (reason !== undefined) {
      fail(gpu, thread, reason)
      break
    }
  }
  gpu.ended.splice(0, count)
  return count
}

/** The calls on the device itself: its opening, the reasons, the poll, the scopes. */
function deviceCalls(gpu: Gpu): Record<string, GpuCall> {
  return {
    open: ([storage, at]) =>
      openDevice(Number(storage)).then((device) => {
        gpu.device = device
        void device.lost.then((info) => lose(gpu, `the device was lost (${info.message})`))
        device.onuncapturederror = ({ error }) =>
          lose(gpu, `an error no scope caught: ${error.message}`)
        const view = new DataView(gpu.memory())
        view.setBigUint64(Number(at), BigInt(device.limits.maxStorageBufferBindingSize), true)
        view.setBigUint64(Number(at) + 8, BigInt(device.limits.maxBufferSize), true)
        return 0
      }),
    reason: ([at, cap], thread) => {
      const bytes = encoder.encode(scopesOf(gpu, thread).reason)
      new Uint8Array(gpu.memory(), Number(at), Number(cap)).set(bytes.subarray(0, Number(cap)))
      return bytes.length
    },
    poll: ([at, cap], thread) => {
      if (!gpu.lost) return pollTickets(gpu, thread, Number(at), Number(cap))
      fail(gpu, thread, gpu.lost)
      return LOST
    },
    push_scopes: (_, thread) => {
      scopesOf(gpu, thread).groups.push(FILTERS.map(() => null))
      return 0
    },
    pop_scopes: async (_, thread) => {
      // The innermost first, the first error any caught.
      const scopes = scopesOf(gpu, thread)
      await scopes.filed
      const caught = scopes.groups.pop()?.findLast((error) => error !== null)
      return caught === undefined ? 0 : fail(gpu, thread, caught || 'an error without words')
    },
  }
}

/** The calls that make objects: buffers, programs, layouts, bind groups, and their release. */
function objectCalls(gpu: Gpu): Record<string, GpuCall> {
  return {
    buffer: ([size, usage, label, length], thread) =>
      made(gpu, thread, (device) =>
        device.createBuffer({
          size: Number(size),
          usage: Number(usage),
          label: text(gpu, label, length),
        }),
      ),
    destroy: ([buffer]) => (held<GPUBuffer | undefined>(gpu, buffer)?.destroy(), 0),
    // A buffer's memory goes back when its last holder lets go, as wgpu's does: the work submitted
    // before still reads it, WebGPU defers its end until then.
    release: ([handle]) => {
      const object = gpu.handles.get(Number(handle))
      if (object instanceof GPUBuffer) object.destroy()
      gpu.handles.delete(Number(handle))
      return 0
    },
    module: ([wgsl, length, label, labelLength], thread) =>
      made(gpu, thread, (device) =>
        device.createShaderModule({
          code: text(gpu, wgsl, length),
          label: text(gpu, label, labelLength),
        }),
      ),
    layout: ([at, count], thread) =>
      made(gpu, thread, (device) =>
        device.createBindGroupLayout({
          entries: Array.from(words(gpu, at, count), (kind, binding) => ({
            binding,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: BINDINGS[kind] },
          })),
        }),
      ),
    pipeline: ([layout, module, entry, length], thread) =>
      madeLater(gpu, thread, (device) =>
        device.createComputePipelineAsync({
          layout: device.createPipelineLayout({
            bindGroupLayouts: [held<GPUBindGroupLayout>(gpu, layout)],
          }),
          compute: {
            module: held<GPUShaderModule>(gpu, module),
            entryPoint: text(gpu, entry, length),
          },
        }),
      ),
    bind: ([layout, at, count], thread) =>
      made(gpu, thread, (device) =>
        device.createBindGroup({
          layout: held<GPUBindGroupLayout>(gpu, layout),
          entries: Array.from(words(gpu, at, count), (buffer, binding) => ({
            binding,
            resource: { buffer: held<GPUBuffer>(gpu, buffer) },
          })),
        }),
      ),
  }
}

/** The commands `recorded` lays out (a copy, `COPY`, or a pass), encoded into `encoder`. */
function encode(gpu: Gpu, encoder: GPUCommandEncoder, recorded: Uint32Array) {
  const wide = (at: number) => uint64FromWords(recorded[at], recorded[at + 1])
  for (let at = 0; at < recorded.length;) {
    if (recorded[at] === COPY) {
      const [from, to] = [
        held<GPUBuffer>(gpu, recorded[at + 1]),
        held<GPUBuffer>(gpu, recorded[at + 2]),
      ]
      encoder.copyBufferToBuffer(from, wide(at + 3), to, wide(at + 5), wide(at + 7))
      at += COPY_WORDS
      continue
    }
    const pass = encoder.beginComputePass()
    pass.setPipeline(held<GPUComputePipeline>(gpu, recorded[at + 1]))
    pass.setBindGroup(0, held<GPUBindGroup>(gpu, recorded[at + 2]))
    pass.dispatchWorkgroups(recorded[at + 3])
    pass.end()
    at += DISPATCH_WORDS
  }
}

/** The calls of the work: writes, submissions, read-backs. */
function workCalls(gpu: Gpu): Record<string, GpuCall> {
  return {
    write: ([buffer, offset, at, length], thread) => {
      guarded(gpu, thread, (device) => {
        // Read from the module's shared memory as it is now, which WebGPU's writes allow.
        const view = new Uint8Array(gpu.memory(), Number(at), Number(length))
        const data = view as Uint8Array<ArrayBuffer>
        device.queue.writeBuffer(held<GPUBuffer>(gpu, buffer), Number(offset), data)
      })
      return 0
    },
    submit: ([at, count, ticket], thread) => {
      guarded(gpu, thread, (device) => {
        const commands = device.createCommandEncoder()
        encode(gpu, commands, words(gpu, at, count))
        device.queue.submit([commands.finish()])
      })
      // Its end is told even when the device refused it: the thread then finds the refusal in its
      // scopes rather than waiting for an end that never comes.
      if (ticket) {
        const done = gpu.device?.queue.onSubmittedWorkDone() ?? Promise.resolve()
        void done.then(() => gpu.ended.push({ ticket: Number(ticket) }))
      }
      return 0
    },
    // Inside the thread's scopes, as wgpu files a refused mapping in the caller's; its ticket ends
    // whatever happens, its reason with it when it failed.
    map: ([buffer, bytes, ticket], thread) => {
      const mapped = held<GPUBuffer | undefined>(gpu, buffer)
      const end = (reason?: unknown) =>
        gpu.ended.push(
          reason === undefined
            ? { ticket: Number(ticket) }
            : { ticket: Number(ticket), reason: String(reason) },
        )
      if (!mapped) end('the buffer to map was never made')
      // A mapping refused at once ends its ticket with its own cause.
      else if (
        !guarded(gpu, thread, () => {
          try {
            void mapped.mapAsync(GPUMapMode.READ, 0, Number(bytes)).then(() => end(), end)
          } catch (error) {
            end(error)
          }
          return true
        })
      )
        end(NEVER_OPENED)
      return 0
    },
    // A mapping refused throws: its reason is the thread's, its answer 1 (`served`).
    read: ([buffer, bytes, at]) => {
      const mapped = held<GPUBuffer>(gpu, buffer)
      const range = new Uint8Array(mapped.getMappedRange(0, Number(bytes)))
      new Uint8Array(gpu.memory(), Number(at), Number(bytes)).set(range)
      mapped.unmap()
      return 0
    },
  }
}

/** The adapter the page offers, high performance first, opened with the storage buffers the bake
 *  binds and its largest binding and buffer. */
async function openDevice(storage: number): Promise<GPUDevice> {
  const offer = (globalThis.navigator as Navigator | undefined)?.gpu
  if (!offer) throw new Error('this page offers no WebGPU')
  const adapter = await offer.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('no GPU adapter was found')
  const offered = adapter.limits
  if (offered.maxStorageBuffersPerShaderStage < storage)
    throw new Error(
      `the adapter binds ${offered.maxStorageBuffersPerShaderStage} storage buffers, the bake needs ${storage}`,
    )
  return adapter.requestDevice({
    label: 'HLOD',
    requiredLimits: {
      maxStorageBuffersPerShaderStage: storage,
      maxStorageBufferBindingSize: offered.maxStorageBufferBindingSize,
      maxBufferSize: offered.maxBufferSize,
    },
  })
}
