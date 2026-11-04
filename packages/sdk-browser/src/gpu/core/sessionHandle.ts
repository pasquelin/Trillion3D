/**
 * A session's handle on a device the world keeps across sessions (`deviceOwners.ts` says why).
 *
 * A plain object built once per session. Its `create*` join the session's tag to the label, so
 * that an error naming an object names its session (a view is named by its texture: the
 * implementation writes `[TextureView of Texture "label"]`); `limits`, `features` and `lost` are
 * the device's, and its `queue` forwards to the device's. Once released, the handle is inert: a
 * `create*` throws an `AbortError`, so the work still running stops there, and the queue writes and
 * submits nothing. A tagged label is made once and set on the caller's descriptor for the call only,
 * so a `create*` allocates nothing of its own; on Apple's GPUs an encoder is one object more, with a
 * native encoder and command buffer a piece, the queue sending its pieces together (`commandPieces.ts`).
 *
 * One hook slot per handle (`hookSession`), `null` while nothing times the session's work outside
 * its images: set, every encoder the handle makes is the hook's and every buffer the queue takes is
 * told it (`../../diagnostic/time/gpu/outside.ts`); the image path and the timers make theirs
 * through the raw door (`rawEncoder`), which the hook never sees.
 */
import { EncoderInPieces, submitWithPieces } from './commandPieces.ts'
import { gpuCapsOf } from './gpuCaps.ts'

const TAG = /@t3d:(\d+)/g
const TAGGED = /@t3d:\d+$/

/** The tag that names session `id` in its labels. */
export const sessionTag = (id: number) => `@t3d:${id}`
/** The sessions a message names, by id. */
export const tagsIn = (message: string) => Array.from(message.matchAll(TAG), (m) => Number(m[1]))
/** True when `label` names no session: what the device keeps for every session. */
export const namesNoSession = (label: string | undefined) => !label || !TAGGED.test(label)

const CREATES = [
  'createBuffer',
  'createTexture',
  'createSampler',
  'createBindGroupLayout',
  'createPipelineLayout',
  'createBindGroup',
  'createShaderModule',
  'createComputePipeline',
  'createRenderPipeline',
  'createComputePipelineAsync',
  'createRenderPipelineAsync',
  'createCommandEncoder',
  'createRenderBundleEncoder',
  'createQuerySet',
] as const

type Labelled = { label?: string } | undefined
type Queue = Pick<
  GPUQueue,
  'writeBuffer' | 'writeTexture' | 'copyExternalImageToTexture' | 'submit' | 'onSubmittedWorkDone'
> & {
  /** The submits this session made: what tells a device answer taken at one submit from one that
   *  later submits have outrun (`queueSubmits`). */
  readonly submits: number
}

/** How many submits the session's queue has taken, or `undefined` for a device that counts none:
 *  a caller that kept `onSubmittedWorkDone` at a count reuses it only while the count stands. */
export const queueSubmits = (device: GPUDevice | undefined) =>
  (device?.queue as Partial<Queue> | undefined)?.submits

/** Each handle → the device behind it. */
const devices = new WeakMap<object, GPUDevice>()

/** The handles released: their queues submit nothing more. */
const releasedHandles = new WeakSet<object>()

/** Whether `device` is a session's handle that was released: nothing it encoded will ever reach
 *  the queue (its submits are dropped), so no encoder of it binds anything any more. */
export const sessionReleased = (device: GPUDevice) => releasedHandles.has(device)

/** The device behind a session's handle — what every session shares is created on it, and the
 *  canvas takes it; `device` itself when it is no handle. */
export const sharedGpuDevice = (device: GPUDevice) => devices.get(device) ?? device

/** What a session's hook is told (`hookSession`): it makes the encoders the session asks for, and
 *  hears the buffers the session's queue takes. */
export type SessionHook = {
  encoder(descriptor: GPUCommandEncoderDescriptor | undefined): GPUCommandEncoder
  submitted(buffers: Iterable<GPUCommandBuffer>): void
}

/** A handle's door to its encoders: the hook while one is set, and the raw maker it skips. */
type Door = {
  hook: SessionHook | null
  raw: (descriptor?: GPUCommandEncoderDescriptor) => GPUCommandEncoder
}

/** Each handle → its door. */
const doors = new WeakMap<object, Door>()

/** Sets the hook of the session whose handle is `device`, or takes it off (`null`): from now on its
 *  encoders and submits go through `hook`. False for a device that is no session's handle. */
export function hookSession(device: GPUDevice, hook: SessionHook | null) {
  const door = doors.get(device)
  if (door) door.hook = hook
  return door !== undefined
}

/** An encoder of `device` that its session's hook never sees, labelled as any of the handle's:
 *  what the image path and the timers make theirs with. */
export function rawEncoder(device: GPUDevice, descriptor?: GPUCommandEncoderDescriptor) {
  const door = doors.get(device)
  return door ? door.raw(descriptor) : device.createCommandEncoder(descriptor)
}

/** The device's queue as a session sees it: its writes and submits go no more once it is released;
 *  a submit is told to the door's hook while one is set. */
function sessionQueue(device: GPUDevice, isReleased: () => boolean, door: Door): Queue {
  let submits = 0
  return {
    get submits() {
      return submits
    },
    writeBuffer(buffer, offset, data, from, size) {
      if (!isReleased()) device.queue.writeBuffer(buffer, offset, data, from, size)
    },
    writeTexture(destination, data, layout, size) {
      if (!isReleased()) device.queue.writeTexture(destination, data, layout, size)
    },
    copyExternalImageToTexture(source, destination, size) {
      if (!isReleased()) device.queue.copyExternalImageToTexture(source, destination, size)
    },
    submit(buffers) {
      if (isReleased()) return
      submits++
      if (door.hook !== null) door.hook.submitted(buffers)
      submitWithPieces(device.queue, buffers)
    },
    onSubmittedWorkDone: () => device.queue.onSubmittedWorkDone(),
  }
}

/** `handle`'s door (`Door`): its encoders go through it, the hook's while one is set, one test
 *  otherwise. */
function openDoor(handle: Record<string, unknown>, device: GPUDevice) {
  const tagged = handle.createCommandEncoder as Door['raw']
  // On the GPUs that refuse several passes in a command buffer, each pass in its own, every encoder
  // the session's: released, its next piece aborts the work still running, as any `create*`. Any
  // other GPU keeps each encoder one command buffer.
  const raw: Door['raw'] = gpuCapsOf(device).apple
    ? (descriptor) => new EncoderInPieces(() => tagged(descriptor))
    : tagged
  const door: Door = { hook: null, raw }
  handle.createCommandEncoder = (descriptor?: GPUCommandEncoderDescriptor) =>
    door.hook === null ? raw(descriptor) : door.hook.encoder(descriptor)
  doors.set(handle, door)
  return door
}

/** `device` as the session tagged `tag` sees it, and `release`, which makes it inert. */
export function sessionHandle(device: GPUDevice, tag: string) {
  let released = false
  const untitled = { label: tag }
  /** Each label the engine wrote → the same label tagged, made once. */
  const named = new Map<string, string>()
  const tagged = (label: string) => {
    let name = named.get(label)
    if (name === undefined) named.set(label, (name = `${label} ${tag}`))
    return name
  }
  const target = device as unknown as Record<string, (descriptor: Labelled) => unknown>
  const handle: Record<string, unknown> = {
    limits: device.limits,
    features: device.features,
    lost: device.lost,
  }
  for (const name of CREATES)
    if (typeof target[name] === 'function')
      handle[name] = (descriptor: Labelled) => {
        if (released) throw new DOMException(`Session ${tag} released the device`, 'AbortError')
        if (!descriptor) return target[name](untitled)
        // The caller's descriptor carries the tagged label for the call only: the device reads it
        // there and then, and nothing is copied.
        const label = descriptor.label
        descriptor.label = label ? tagged(label) : tag
        try {
          return target[name](descriptor)
        } finally {
          if (label === undefined) delete descriptor.label
          else descriptor.label = label
        }
      }
  // The device's error scopes are one stack every session shares: a released handle opens none,
  // and closes only those it opened, so it can neither leave one open nor close another's.
  let scopes = 0
  if (device.pushErrorScope)
    handle.pushErrorScope = (filter: GPUErrorFilter) => {
      if (released) return
      scopes++
      device.pushErrorScope(filter)
    }
  if (device.popErrorScope)
    handle.popErrorScope = () => {
      if (!scopes) return Promise.resolve(null)
      scopes--
      return device.popErrorScope()
    }
  handle.queue = sessionQueue(device, () => released, openDoor(handle, device))
  devices.set(handle, device)
  return {
    device: handle as unknown as GPUDevice,
    release() {
      released = true
      releasedHandles.add(handle)
    },
  }
}
