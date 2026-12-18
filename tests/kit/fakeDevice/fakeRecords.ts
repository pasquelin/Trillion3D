/** What `fakeDevice()` records and the options it takes, apart so the device stays readable. */
import type { PackedDag } from '../../../packages/sdk-browser/src/geometry/dag/types.ts'
import { bytesOf } from './globals.ts'
import type { PassCommands } from './fakeRenderPass.ts'

export type Numbers =
  Float32Array | Float64Array | Int32Array | Uint32Array | Uint16Array | Uint8Array

/** `target` holding `value` at `name`, read and written as any member but not enumerable: a GPU
 *  object's bulky backing (a buffer's bytes, a texture's words and views) that a failing assert's
 *  diff, which walks enumerable members at any depth and prints whole arrays, never prints. */
export function hideBacking<T extends object, K extends string, V>(target: T, name: K, value: V) {
  // Enumerable said: a member already there keeps every attribute the definition leaves out.
  const member = { value, enumerable: false, writable: true, configurable: true }
  return Object.defineProperty(target, name, member) as T & { [key in K]: V }
}

/** A buffer as the fake creates it: its descriptor, its bytes — what writes, copies, clears, the
 *  kernels the device runs and a test (`plant`) leave there, not enumerable (`hideBacking`) —; a
 *  range mapped is a copy. */
export type FakeBuffer = {
  label?: string
  size: number
  usage: number
  data: Uint8Array
  mapAsync(mode?: number, offset?: number, size?: number): Promise<void>
  getMappedRange(offset?: number, size?: number): ArrayBuffer
  unmap(): void
  destroy(): void
}
/** A texture as the fake creates it: its descriptor with its size read out, and the views made of
 *  it, each its descriptor over the texture's format; its views and words not enumerable
 *  (`hideBacking`). */
export type FakeTexture = GPUTextureDescriptor & {
  width: number
  height: number
  depthOrArrayLayers: number
  mipLevelCount: number
  views: GPUTextureViewDescriptor[]
  createView(descriptor?: GPUTextureViewDescriptor): GPUTextureViewDescriptor
  destroy(): void
  /** The words a 32-bit integer texture holds, as the queue wrote them (`writeTexels`): layer after
   *  layer, row after row, texel after texel; none before a write. */
  words?: Uint32Array
}
/** One `queue.writeBuffer`: `data` a copy of what it sent — the window `dataOffset` and `size`
 *  (elements of the source, bytes of an `ArrayBuffer`) cut out of its source —; `seq` its rank among
 *  the queue's writes and submits. */
export type FakeWrite = {
  buffer: GPUBuffer
  offset: number
  data: Numbers
  dataOffset: number
  size?: number
  seq: number
}
/** One `queue.writeTexture`: its destination, a copy of its bytes and the buffer they were handed
 *  in (`source`: which array a caller sent, its own or one it made), its layout and extent, and its
 *  rank among the queue's writes and submits. */
export type FakeTextureWrite = {
  destination: GPUTexelCopyTextureInfo
  data: Numbers
  source: ArrayBufferLike
  layout: GPUTexelCopyBufferLayout
  size: GPUExtent3D
  seq: number
}
/** One compute dispatch an encoder recorded, in order: its pass (its index in `passDescriptors`),
 *  its pipeline's entry point, and the buffer and byte offset an indirect one reads its arguments
 *  from, or the groups of a direct one along x, and its rows along y when there are several. */
export type FakeDispatch = {
  pass: number
  entryPoint: string
  buffer?: GPUBuffer
  offset?: number
  direct?: number
  rows?: number
}
/** The entry points of `dispatches`, in order. */
export const dispatchedEntries = (dispatches: readonly FakeDispatch[]) =>
  dispatches.map(({ entryPoint }) => entryPoint)
/** What `pick` reads of each command `passes` took, in order: a pass's commands, then the next's. */
export const passCommands = <T>(
  passes: readonly { commands: PassCommands }[],
  pick: (name: string, args: unknown[]) => readonly T[],
): T[] => passes.flatMap(({ commands }) => commands.flatMap(([name, args]) => pick(name, args)))
/** The entry point a command sets, its `setPipeline`'s; none for any other command. */
export const entryPointSet = (name: string, [pipeline]: unknown[]) =>
  name === 'setPipeline' ? [(pipeline as { entryPoint: string }).entryPoint] : []
/** The entry points `passes` set, in order. */
export const entryPointsSet = (passes: readonly { commands: PassCommands }[]) =>
  passCommands(passes, entryPointSet)
/** What a resource carries that `madeAlive` reads: the label it was made with. */
type Labelled = { label?: string }
/** The resources a test asks after (`madeAlive`): by a label they equal, a pattern their label
 *  matches, or its own test of the label and the resource. */
type HeldLabels<Made extends Labelled = Labelled> =
  string | RegExp | ((label: string | undefined, made: Made) => boolean)

/** The resources of `made` — by default every buffer then every texture `gpu` made — that `held`
 *  names and `gpu` has not destroyed, in the order they were made. */
export function madeAlive<Made extends Labelled = Labelled>(
  gpu: {
    buffers: readonly Labelled[]
    textures: readonly Labelled[]
    destroyed: readonly object[]
  },
  held: HeldLabels<Made>,
  made: readonly Made[] = [...gpu.buffers, ...gpu.textures] as Made[],
): Made[] {
  const names =
    typeof held === 'string'
      ? (label: string | undefined) => label === held
      : held instanceof RegExp
        ? (label: string | undefined) => held.test(label ?? '')
        : held
  return made.filter((one) => names(one.label, one) && !gpu.destroyed.includes(one))
}
/** The texels `writes` sent into the texture labelled `label`: each write's extent, its width by
 *  its rows by its layers, summed. */
export const texelsWritten = (writes: readonly FakeTextureWrite[], label: string) =>
  writes
    .filter(({ destination }) => (destination.texture as Labelled).label === label)
    .reduce((sum, { size }) => {
      const [w = 1, h = 1, d = 1] = size as number[]
      return sum + w * h * d
    }, 0)

/** The last write the queue sent into a buffer whose label ends with `suffix`, if any. */
export const lastWrittenTo = ({ writes }: { writes: readonly FakeWrite[] }, suffix: string) =>
  writes.findLast(({ buffer }) => buffer.label?.endsWith(suffix))

/** The entries a bind group layout the fake device made holds, as it was described. */
export const layoutEntriesOf = (layout: GPUBindGroupLayout): GPUBindGroupLayoutEntry[] => [
  ...(layout as unknown as { entries: Iterable<GPUBindGroupLayoutEntry> }).entries,
]

/** One `copyBufferToBuffer` an encoder recorded, in the order it was encoded. */
export type FakeCopy = {
  from: GPUBuffer
  fromOffset: number
  to: GPUBuffer
  toOffset: number
  size: number
}
/** One `copyTextureToTexture` an encoder recorded, in the order it was encoded. */
export type FakeTextureCopy = {
  from: GPUTexelCopyTextureInfo
  to: GPUTexelCopyTextureInfo
  size: GPUExtent3D
}
/** One `copyTextureToBuffer` or `copyBufferToTexture` an encoder recorded, in order. */
export type FakeTextureBufferCopy = {
  source: GPUTexelCopyTextureInfo | GPUTexelCopyBufferInfo
  destination: GPUTexelCopyTextureInfo | GPUTexelCopyBufferInfo
  size: GPUExtent3D
}
/** One `resolveQuerySet` an encoder recorded, in order. */
export type FakeResolve = {
  querySet: GPUQuerySet
  first: number
  count: number
  destination: GPUBuffer
  offset: number
}
/** What a device's loss says, as WebGPU's `GPUDeviceLostInfo`. */
export type LostInfo = { reason: string; message: string }

/** The window of `data` a write sent: `dataOffset` and `size` count elements of `data`. */
export const written = ({ data }: FakeWrite) => data

/** The bytes a write sent, where they sit in its copy (`written`, read as bytes). */
export const writtenBytes = (write: FakeWrite) => {
  const data = written(write)
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/** Applies `write` to `bytes`, its buffer's own copy. */
function replayWrite(bytes: ArrayBuffer, write: FakeWrite) {
  const data = written(write)
  new Uint8Array(bytes, write.offset, data.byteLength).set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  )
}

/** Applies the writes to `bytes`, the buffer's own copy, in order, then forgets them. */
export function replayWrites(bytes: ArrayBuffer, writes: FakeWrite[]) {
  for (const write of writes.splice(0)) replayWrite(bytes, write)
}

/** Applies the writes, in order, each to `copies`' copy of its buffer — the GPU's, zero when its
 *  first write comes —, then forgets them: the writes applied. */
export function replayIntoCopies(copies: Map<GPUBuffer, ArrayBuffer>, writes: FakeWrite[]) {
  const sent = writes.splice(0)
  for (const write of sent) {
    let copy = copies.get(write.buffer)
    if (!copy) copies.set(write.buffer, (copy = new ArrayBuffer(write.buffer.size)))
    replayWrite(copy, write)
  }
  return sent
}

/** `data` as the numbers a queue's write counts in: a typed array's own elements, the bytes of
 *  anything else WebGPU takes — an `ArrayBuffer`, a `SharedArrayBuffer`, a `DataView`'s window
 *  (`bytesOf`). */
export const numbersOf = (data: GPUAllowSharedBufferSource): Numbers =>
  ArrayBuffer.isView(data) && !(data instanceof DataView) ? (data as Numbers) : bytesOf(data)

/** A copy of what `data` holds (`numbersOf`). */
export const copyOf = (data: GPUAllowSharedBufferSource): Numbers => numbersOf(data).slice()

/** A copy of the window a `writeBuffer` sends out of `data`: `dataOffset` and `size` count its
 *  elements (`numbersOf`), bytes but for a typed array. */
export const windowOf = (data: GPUAllowSharedBufferSource, dataOffset = 0, size?: number) =>
  numbersOf(data).slice(dataOffset, size === undefined ? undefined : dataOffset + size)

/** A buffer or texture creation `refuse` is asked about, and how it fails: `'throw'` throws
 *  `NO_MEMORY` at the call; `'oom'` returns the resource and leaves an out-of-memory error in the
 *  innermost error scope open, as a driver does. */
type Refusal = 'throw' | 'oom' | undefined
export type FakeDeviceOptions = {
  /** The device's `limits`, absent when not given. */
  limits?: Record<string, number>
  refuse?: (descriptor: GPUBufferDescriptor | GPUTextureDescriptor) => Refusal
  /** Every compute pipeline is refused (`NO_COMPUTE`), as a device refuses a stage it cannot
   *  build: the asynchronous build rejects, the immediate one throws. */
  failCompute?: boolean
  /** `false`: the device builds its pipelines at the call alone, offering no `…Async`. */
  asyncPipelines?: boolean
  /** Every buffer's `mapAsync` settles when this does; at once when not given. */
  mapping?: Promise<void>
  /** Every mapping refuses (`MAP_FAILED`), the explicit capture's but. */
  failMap?: boolean
  /** The features the device granted; none when not given. */
  features?: readonly GPUFeatureName[]
  /** The DAG the selection kernels the device runs read when the session uploads none. */
  packed?: PackedDag
  /** The first visibility pass is refused at its beginning (`VIS_FAIL`). */
  failVisPass?: boolean
  /** The visibility bins' scatter pipeline is refused (`NO_BINS`). */
  failBins?: boolean
  /** Every shader module reports a compilation error. */
  failCompile?: boolean
  /** Checks `device.create…` alone: a synchronous one made while no error scope is open throws
   *  `created outside any error scope: <method> <label>`. For the tests of validated builds
   *  (`validationScope`), not the frame's, where encoders and bind groups are rightly unscoped. */
  strictScopes?: boolean
  /** An encoder's copies, clears and kernels run when its command buffer is submitted, as on a GPU;
   *  one never submitted runs nothing. Otherwise they run as they are encoded. */
  deferred?: boolean
  /** Its encoders answer as the timed ones do (`isTimed`). */
  timed?: boolean
  /** With `timed`, the detail is asked (`isTimedApart`): a pass for each step of a run. */
  timedApart?: boolean
  /** A test's own double of the kernel `entryPoint` dispatched with group `bind`, called as it is
   *  encoded: the work it returns runs in the kit's double's place, none for the kit's own. `call`
   *  holds the dispatch — its workgroups and rows, or its arguments' buffer and offset —, every
   *  group set with its offsets, and the pipeline (its module's code among it). */
  kernel?: (
    entryPoint: string,
    bind: unknown,
    offsets?: readonly number[],
    call?: KernelCall,
  ) => (() => void) | undefined
}

/** The groups a compute pass has set, by index, each with its dynamic offsets. */
export type KernelGroups = Array<{ bind: unknown; offsets?: number[] } | undefined>

/** A dispatch as a test's double reads it (`FakeDeviceOptions.kernel`): its grid or its arguments'
 *  buffer (`FakeDispatch`), every group set, and its pipeline — its module's code among it. */
export type KernelCall = Omit<FakeDispatch, 'pass' | 'entryPoint'> & {
  groups: KernelGroups
  pipeline?: { entryPoint: string; module?: { code?: string } }
}

/** A pages backend run whole on the device: a MiB a buffer and a binding, its pipelines built at
 *  the call, as a software adapter does. */
export const BACKEND: FakeDeviceOptions = {
  limits: { maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 20 },
  asyncPipelines: false,
}

/** The program the fake device kept of a shader module it made (`createShaderModule`). */
export function moduleCode(module: GPUShaderModule): string {
  const code: unknown = Reflect.get(module, 'code')
  if (typeof code !== 'string') throw new Error('a shader module the fake device did not make')
  return code
}
