import { releaseAll } from '../../../../sdk-core/src/runtime/releasable.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { retire } from './frameRetire.ts'
import { flightDropped, flightLanded, flightSent, ringFlight } from './readbackLandings.ts'

/** `GPUMapMode.READ`, or its value where a test device leaves the enum empty. */
const mapRead = () => (globalThis as { GPUMapMode?: { READ: number } }).GPUMapMode?.READ ?? 1

/** Maps `buffer`, or its range `offset` and `size`, for reading: held when the GPU has run the
 *  copies into it. The one mapping of a staging buffer that a caller awaits. */
const mapStaging = (buffer: GPUBuffer, offset?: number, size?: number) =>
  Promise.resolve(buffer.mapAsync(mapRead(), offset, size))

/** What `settled` answers while nothing flies: shared, no promise is made for it. */
const SETTLED: Promise<void> = Promise.resolve()

/** A staging buffer of `bytes` bytes under `label`: a copy lands in it, and it maps for reading. */
const createStaging = (device: Pick<GPUDevice, 'createBuffer'>, label: string, bytes: number) =>
  device.createBuffer({
    label,
    size: bytes,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })

/** A chained read's mapping the device refused (one `destroy` cut short resolves unread): the one
 *  failure such a read meets quietly — a device lost says so itself (`device.lost`); any other is the caller's. */
export class ReadbackRefused extends Error {}

/** A chained read's failure: nothing when its mapping was refused, thrown again otherwise. */
export function unlessRefused(error: unknown) {
  if (!(error instanceof ReadbackRefused)) throw error
}

interface Staging<T> {
  buffer: GPUBuffer
  /** The bytes from its start a chained read mapped, none while the whole buffer is: the range its mapped bytes are asked for by. */
  range?: number
  /** What the frame that took the buffer says of its copy, given back to `read`. */
  tag: T
  /** The reference capture's watch it was made under (`watchRingGrowth`), none outside one. */
  grownUnder?: RingGrowth
  /** Its mapping's number among the ring's while it is in flight, 0 once home (`RingFlight`). */
  seq: number
  /** The mapping's callbacks, made once with the buffer: a frame allocates no closure. */
  mapped(): void
  failed(): void
}

/** A ring of staging buffers read back without a wait (`createReadbackRing`). */
export interface ReadbackRing<T = number> {
  /** A buffer of `bytes` bytes at least (the ring's size by default) to copy this frame's words
   *  into, none while all are in flight or where the device cannot make or map it. A copy whose
   *  encoder was never submitted is still pending: this frame's copy takes its place, and its
   *  `tag` — on a chained ring, never: each take is settled by `submitted` or `dropped`. */
  take(tag?: T, bytes?: number): GPUBuffer | undefined
  /** Whether `take` would give a buffer. */
  available(): boolean
  /** Buffers taken and not back yet: copies not submitted, and mappings in flight. */
  held(): number
  /** Buffers taken whose copy is not submitted yet. */
  pending(): number
  /** Bytes the ring's buffers hold. */
  readonly bytes: number
  /** After `queue.submit` of the encoder the copy was recorded in: the taken buffer — `buffer`
   *  alone, else every one taken — maps. */
  submitted(buffer?: GPUBuffer): void
  /** The encoder the copy was recorded in is never submitted: the taken buffer — `buffer` alone,
   *  else every one taken — is free again, read never. */
  dropped(buffer?: GPUBuffer): void
  /** Held when every mapping in flight has come back. */
  settled(): Promise<void>
  destroy(): void
}

type RingOptions<T> = {
  label: string
  bytes: number
  count: number
  eager?: boolean
  chain?: (read: () => Promise<void>, tag: T) => void
  /** With `chain`, the bytes of a buffer its read needs from its start, given its tag: only that range is mapped (the whole buffer by default). */
  used?: (tag: T) => number
}

/** What a ring's mappings share: whether it is destroyed. */
type RingState = { destroyed: boolean }

/** The staging buffer `buffer` of a ring: once mapped, read over the range it took and freed; once
 *  its mapping failed, freed. Neither frees it past the ring's end; each tells the ring it landed. */
function stagingOf<T>(
  buffer: GPUBuffer,
  state: RingState,
  read: (mapped: ArrayBuffer, staging: GPUBuffer, tag: T) => void,
  free: Staging<T>[],
  landed: (staging: Staging<T>) => void,
) {
  const staging: Staging<T> = {
    buffer,
    tag: undefined as T,
    seq: 0,
    mapped() {
      if (state.destroyed) return landed(staging)
      try {
        // A mapping of a range is read over that range: asking the whole buffer of it is an `OperationError`.
        read(buffer.getMappedRange(0, staging.range), buffer, staging.tag)
      } finally {
        buffer.unmap()
        free.push(staging)
        landed(staging)
      }
    },
    failed() {
      if (!state.destroyed) free.push(staging)
      landed(staging)
    },
  }
  return staging
}

/** A reference capture's watch over the rings of `device` (`watchRingGrowth`): how each staging
 *  buffer a ring made meanwhile is let go once free, and whether the capture is released. */
type RingGrowth = { readonly device: object | undefined; grown: (() => void)[]; released: boolean }

/** The watch of the reference capture drawing now, none outside one. */
let watched: RingGrowth | undefined

/**
 * From a reference capture's take on `device` to the call it returns, its release: each staging
 * buffer a ring made meanwhile — its samples, drawn back to back, grow the rings a burst does — is
 * destroyed at the release where it is free, or as its read comes home after it, so every ring
 * holds again what it held when the capture was taken. An eager ring keeps what it made for its
 * life. Nothing of it runs in a play without a capture: no take reads it, a buffer made reads
 * only whether one watches.
 */
export function watchRingGrowth(device: object | undefined) {
  const growth: RingGrowth = { device, grown: [], released: false }
  watched = growth
  return () => {
    if (watched === growth) watched = undefined
    growth.released = true
    releaseAll(growth.grown)
  }
}

/** `staging`, made while `growth` watches, let go (`letGo`) at the capture's release where free,
 *  and else as its mapping lands after it. */
function grownDuring<T>(
  growth: RingGrowth,
  staging: Staging<T>,
  letGo: (staging: Staging<T>) => void,
) {
  const { mapped, failed } = staging
  staging.grownUnder = growth
  const after = () => void (growth.released && letGo(staging))
  staging.mapped = () => {
    try {
      mapped()
    } finally {
      after()
    }
  }
  staging.failed = () => (failed(), after())
  growth.grown.push(after)
}

/** The buffers of a ring's pool: the free ones, all made, its state and the bytes they count. */
type PoolBuffers<T> = {
  free: Staging<T>[]
  all: Staging<T>[]
  state: RingState
  sized: { bytes: number }
}

/** A buffer taken out of the ring's list, the ring's bytes counted without it. */
function unlist<T>({ all, sized }: PoolBuffers<T>, staging: Staging<T>) {
  all.splice(all.indexOf(staging), 1)
  sized.bytes -= staging.buffer.size
}

/** A buffer made during a reference capture, once free: destroyed, the ring's bytes counted
 *  without it (`watchRingGrowth`). */
function letGoOf<T>(buffers: PoolBuffers<T>, staging: Staging<T>) {
  const at = buffers.free.indexOf(staging)
  if (at < 0) return
  buffers.free.splice(at, 1)
  unlist(buffers, staging)
  staging.buffer.destroy()
}

/** A held buffer taken out of the ring while a reference capture watches (`watchRingGrowth`):
 *  put back at its release, the buffer made in its place let go then, so the ring holds again
 *  what it held when the capture was taken; destroyed there if the ring was meanwhile. */
function setAside<T>(
  { free, all, state, sized }: PoolBuffers<T>,
  growth: RingGrowth,
  staging: Staging<T>,
) {
  growth.grown.push(() => {
    if (state.destroyed) return staging.buffer.destroy()
    free.push(staging)
    all.push(staging)
    sized.bytes += staging.buffer.size
  })
}

/** The buffers of a ring: the free ones, all made, how a mapping is sent and lands — counted on
 *  its session's landings while one is in flight (`RingFlight`) —, and how a free buffer of a size
 *  is found or made. */
function createStagingPool<T>(
  device: GPUDevice,
  options: RingOptions<T>,
  read: (mapped: ArrayBuffer, staging: GPUBuffer, tag: T) => void,
  /** Where the bytes of the buffers made are counted: the ring's own field. */
  sized: { bytes: number },
) {
  const free: Staging<T>[] = [],
    all: Staging<T>[] = [],
    waiting: Array<() => void> = [],
    state: RingState = { destroyed: false },
    flight = ringFlight(device, all)
  const landed = (staging: Staging<T>) => {
    flightLanded(flight, staging)
    if (flight.flying === 0) releaseAll(waiting)
  }
  const make = (bytes: number) => {
    let buffer: GPUBuffer
    try {
      buffer = createStaging(device, options.label, bytes)
    } catch {
      // Refused — the budget, the device —: this take gets none, the next asks again.
      return undefined
    }
    const staging = stagingOf(buffer, state, read, free, landed)
    all.push(staging)
    sized.bytes += buffer.size
    if (watched?.device === device && !options.eager) grownDuring(watched, staging, letGo)
    return staging
  }
  const buffers: PoolBuffers<T> = { free, all, state, sized }
  const letGo = (staging: Staging<T>) => letGoOf(buffers, staging)
  const room = () => !state.destroyed && all.length < options.count
  /** A free buffer of `bytes` at least: one held, made again when too small, or a new one. One
   *  outgrown while a reference capture watches is set aside, unless that watch made it: then it
   *  was never the ring's before the capture, and goes now. */
  const freeOf = (bytes: number) => {
    const staging = free.pop()
    if (!staging) return room() ? make(bytes) : undefined
    if (staging.buffer.size >= bytes) return staging
    unlist(buffers, staging)
    if (watched?.device === device && !options.eager && staging.grownUnder !== watched)
      setAside(buffers, watched, staging)
    else staging.buffer.destroy()
    return make(bytes)
  }
  if (options.eager) {
    for (let k = 0; k < options.count && room(); k++) make(options.bytes)
    // Taken in the order made; each one read is the next taken.
    appendAll(free, all.slice().reverse())
  }
  return { free, all, waiting, state, flight, landed, room, freeOf }
}

/** Settles the buffers taken, `pending` — `buffer` alone, else all — by `act`, in the order taken. */
function settle<T>(
  pending: Staging<T>[],
  buffer: GPUBuffer | undefined,
  act: (staging: Staging<T>) => void,
) {
  if (!pending.length) return
  let kept = 0
  for (const staging of pending.splice(0))
    if (buffer && staging.buffer !== buffer) pending[kept++] = staging
    else act(staging)
}

/** The chained read of `staging`: mapped behind the caller's work, read, given back. */
async function mapThenRead<T>(
  state: RingState,
  landed: (staging: Staging<T>) => void,
  staging: Staging<T>,
  used?: (tag: T) => number,
) {
  if (state.destroyed) return landed(staging)
  try {
    staging.range = used?.(staging.tag)
    await mapStaging(staging.buffer, 0, staging.range)
  } catch (cause) {
    staging.failed()
    if (state.destroyed) return
    throw new ReadbackRefused('READBACK_MAP_REFUSED', { cause })
  }
  staging.mapped()
}

/**
 * THE ONE RING OF STAGING BUFFERS a counter, a status word, a cut's lists or an image's timestamps
 * come back through a few frames late: a frame `take`s one, copies into it, and once its encoder is
 * submitted (`submitted`) the buffer maps, `read` sees its range in place (no copy of it), and it
 * is free again. No frame waits: when every buffer is in flight, `take` gives none and that frame
 * samples nothing.
 *
 * At most `count` buffers under `label`, each of `bytes` bytes or what a take asks — a free one too
 * small for it is made again at its size —, made when first taken (all at once with `eager`).
 * `read(mapped, staging, tag)` runs when a buffer maps, over the mapped range valid for that call
 * alone. With `chain`, a caller whose reads land in order is handed each read (`chain(read, tag)`)
 * to run behind its own work: the buffer is mapped only then, the read awaited there, and a mapping
 * refused rejects with `ReadbackRefused`, one `destroy` cut short resolves with nothing read.
 *
 * `destroy` gives every buffer back: a buffer taken whose copy waits for its encoder's submit — an
 * image held open for its display window — is retired on `device` (`retire`), destroyed once that
 * encoder settles; the others at once. `device` is a session's device, its handle or a face of
 * one (`deviceFace`): the retire list files a buffer under the device behind each.
 */
export function createReadbackRing<T = number>(
  device: GPUDevice,
  options: RingOptions<T>,
  read: (mapped: ArrayBuffer, staging: GPUBuffer, tag: T) => void,
): ReadbackRing<T> {
  const pending: Staging<T>[] = []
  const { chain } = options
  const map = (staging: Staging<T>) => {
    flightSent(flight, staging)
    if (chain) chain(() => mapThenRead(state, landed, staging, options.used), staging.tag)
    else staging.buffer.mapAsync(mapRead()).then(staging.mapped, staging.failed)
  }
  const back = (staging: Staging<T>) => void (state.destroyed || free.push(staging))
  // The bytes its buffers hold, a field the pool counts them in: a getter made the ring a
  // dictionary, every call on it a lookup by name.
  const ring: ReadbackRing<T> & { bytes: number } = {
    bytes: 0,
    take(tag, bytes = options.bytes) {
      if (state.destroyed) return undefined
      // Read in place: popped and pushed again, the list gives its store back and takes another.
      const last = chain ? undefined : pending[pending.length - 1]
      if (last && last.buffer.size >= bytes) {
        last.tag = tag as T
        return last.buffer
      }
      if (last) free.push(pending.pop()!)
      const staging = freeOf(bytes)
      if (!staging) return undefined
      staging.tag = tag as T
      pending.push(staging)
      return staging.buffer
    },
    available: () =>
      !state.destroyed && ((!chain && pending.length > 0) || free.length > 0 || room()),
    held: () => pending.length + flight.flying,
    pending: () => pending.length,
    submitted: (buffer) => settle(pending, buffer, map),
    dropped: (buffer) => settle(pending, buffer, back),
    settled: () =>
      flight.flying > 0 ? new Promise<void>((resolve) => waiting.push(resolve)) : SETTLED,
    destroy() {
      state.destroyed = true
      for (const staging of all)
        if (pending.includes(staging)) retire(device, staging.buffer)
        else staging.buffer.destroy()
      all.length = free.length = pending.length = ring.bytes = 0
      flightDropped(flight)
    },
  }
  const { free, all, waiting, state, flight, landed, room, freeOf } = createStagingPool(
    device,
    options,
    read,
    ring,
  )
  return ring
}
