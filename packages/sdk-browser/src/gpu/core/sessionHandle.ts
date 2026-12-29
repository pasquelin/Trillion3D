/**
 * A session's handle on a device the world keeps across sessions (`deviceOwners.ts` says why).
 *
 * A plain object built once per session. Its `create*` join the session's tag to the label, so
 * that an error naming an object names its session (a view is named by its texture: the
 * implementation writes `[TextureView of Texture "label"]`); `limits`, `features` and `lost` are
 * the device's, and its `queue` forwards to the device's. Once released, the handle is inert: a
 * `create*` throws an `AbortError`, so the work still running stops there, and the queue writes and
 * submits nothing. Nothing is allocated per call: each tagged label is made once, and set on the
 * caller's descriptor for the call only.
 *
 * One hook slot per handle (`hookSession`), `null` while nothing times the session's work outside
 * its images: set, every encoder the handle makes is the hook's and every buffer the queue takes is
 * told it (`../../diagnostic/time/gpu/outside.ts`); the image path and the timers make theirs
 * through the raw door (`rawEncoder`), which the hook never sees.
 *
 * What holds back work that a later submit must follow arms the handle's queue (`armQueue`): armed,
 * it goes ahead of every submit and every wait of the session; with nothing armed, one test.
 */
import { joined, type JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import { reportUncaught } from '../../session/thrown.ts'
import { noteCreated } from './pipelineCache.ts'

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
type Queue = JoinedObject &
  Pick<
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

/** Each face → what it is a face of: a session's handle, or a device no session owns. */
const facesOf = new WeakMap<object, GPUDevice>()

/** The session's own device behind `device`: its handle for a face of the handle (`deviceFace`),
 *  `device` itself otherwise — what one session sends, apart from another's on the same device. */
export const sessionDevice = (device: GPUDevice) => facesOf.get(device) ?? device

/** What a plain face of a device carries of it besides its `create*`. */
const SCOPES = ['pushErrorScope', 'popErrorScope'] as const

/** `device` as a plain object, as a session's handle is one: each `create*` and error scope the
 *  device's, bound once — but those `own` replaces —, its `limits`, `features`, `lost` and `queue`;
 *  `sharedGpuDevice` answers for it what it answers for `device` — a face of a session's handle
 *  is a face of the device behind it, so what it retires goes where the handle's own does; and
 *  `sessionDevice` answers the handle. What a device's tenure makes its stand-ins through
 *  (`deviceTenure.ts`). No call allocates. */
export function deviceFace(
  device: GPUDevice,
  own: Partial<Record<(typeof CREATES)[number], (descriptor: never) => unknown>>,
) {
  const target = device as unknown as Record<string, (...args: never[]) => unknown>
  const face: Record<string, unknown> = {
    limits: device.limits,
    features: device.features,
    lost: device.lost,
    queue: device.queue,
  }
  for (const name of CREATES)
    if (typeof target[name] === 'function') face[name] = own[name] ?? target[name].bind(device)
  for (const name of SCOPES)
    if (typeof target[name] === 'function') face[name] = target[name].bind(device)
  devices.set(face, sharedGpuDevice(device))
  facesOf.set(face, sessionDevice(device))
  return face as unknown as GPUDevice
}

/** What a session's hook is told (`hookSession`): it makes the encoders the session asks for, and
 *  hears the buffers the session's queue takes. */
export type SessionHook = {
  encoder(descriptor: GPUCommandEncoderDescriptor | undefined): GPUCommandEncoder
  submitted(buffers: Iterable<GPUCommandBuffer>): void
}

/** A handle's door to its encoders: the hook while one is set, and the raw maker it skips; and to
 *  its queue: what goes ahead of its submits and waits (`armQueue`). */
type Door = {
  hook: SessionHook | null
  raw: (descriptor?: GPUCommandEncoderDescriptor) => GPUCommandEncoder
  armed: Set<() => void>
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

/**
 * `send` runs once ahead of the next submit or wait (`onSubmittedWorkDone`) of the queue of the
 * session whose handle is `device`, whoever makes it: work held back, a batch of pages staged
 * (`../../geometry/pages/install/installer.ts`), reaches the queue before any reader of it. It leaves
 * the queue as it runs, so its own submit does not come back to it; one that cannot send yet arms
 * itself again. Its failure is its own, thrown off the submit it goes ahead of. False on a device
 * that is no session's handle: it has no door, and no such guard.
 */
export function armQueue(device: GPUDevice, send: () => void) {
  const door = doors.get(device)
  door?.armed.add(send)
  return door !== undefined
}

/** `send` runs no more ahead of the queue of the session whose handle is `device` (`armQueue`). */
export function disarmQueue(device: GPUDevice, send: () => void) {
  doors.get(device)?.armed.delete(send)
}

/** Each `send` armed on `door`, in the order armed (`armQueue`); with none, one test. */
function sendArmed(door: Door) {
  if (door.armed.size === 0) return
  const sends = [...door.armed]
  door.armed.clear()
  for (const send of sends)
    try {
      send()
    } catch (error) {
      reportUncaught('Work held back for the queue failed; the submits went on', error)
    }
}

/** What is armed on the queue of the session whose handle is `device` goes now: what closes a round
 *  of its work (`../../diagnostic/time/gpu/outside.ts`) counts it in. */
export function sendHeldWork(device: GPUDevice) {
  const door = doors.get(device)
  if (door && !releasedHandles.has(device)) sendArmed(door)
}

/** The device's queue as a session sees it: its writes and submits go no more once it is released;
 *  what is armed goes ahead of a submit or a wait (`armQueue`); a submit is told to the door's hook
 *  while one is set, after what is armed: the hook hears the buffers in the queue's order. */
function sessionQueue(device: GPUDevice, isReleased: () => boolean, door: Door): Queue {
  let submits = 0
  return joined({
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
      sendArmed(door)
      submits++
      if (door.hook !== null) door.hook.submitted(buffers)
      device.queue.submit(buffers)
    },
    onSubmittedWorkDone() {
      if (!isReleased()) sendArmed(door)
      return device.queue.onSubmittedWorkDone()
    },
  })
}

/** `handle`'s door (`Door`): its encoders go through it, the hook's while one is set, one test
 *  otherwise. */
function openDoor(handle: Record<string, unknown>) {
  const raw = handle.createCommandEncoder as Door['raw']
  const door: Door = { hook: null, raw, armed: new Set() }
  handle.createCommandEncoder = (descriptor?: GPUCommandEncoderDescriptor) =>
    door.hook === null ? raw(descriptor) : door.hook.encoder(descriptor)
  doors.set(handle, door)
  return door
}

/** Each label the engine writes, tagged `tag`: made once a label. One read back off a resource the
 *  session made — another made as it was (`bufferLike`) — names the session already: kept. */
function labelTagger(tag: string) {
  const named = new Map<string, string>(),
    suffix = ` ${tag}`
  return (label: string) => {
    let name = named.get(label)
    if (name === undefined)
      named.set(label, (name = label.endsWith(suffix) ? label : `${label}${suffix}`))
    return name
  }
}

/** `device` as the session tagged `tag` sees it, and `release`, which makes it inert. */
export function sessionHandle(device: GPUDevice, tag: string) {
  let released = false
  const untitled = { label: tag }
  const tagged = labelTagger(tag)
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
          const made = target[name](descriptor)
          // What a pipeline can name is noted by its content: the device keeps its pipelines
          // across sessions (`pipelineCache.ts`).
          noteCreated(device, name, descriptor, made)
          return made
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
  handle.queue = sessionQueue(device, () => released, openDoor(handle))
  devices.set(handle, device)
  return {
    device: handle as unknown as GPUDevice,
    release() {
      released = true
      releasedHandles.add(handle)
    },
  }
}
