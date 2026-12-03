import type { GroupCache } from '../bind/cachedGroup.ts'
import { isMadeEncoder, onSettled, retire } from './frameRetire.ts'

/** An encoder whose runs hold ranks of the pool, until it is submitted or dropped. */
interface Owner {
  readonly encoder: WeakRef<GPUCommandEncoder>
}

/** What a pool holds (`createUniformPool`): its buffers' label and size, its open owners, the open
 *  owner holding each rank, its releases' count, its buffers, and the record its runs answer. */
interface Pool {
  readonly label: string
  readonly bytes: number
  owners: Owner[]
  /** The open owner holding each rank, none where it is free. */
  readonly ranks: (Owner | undefined)[]
  /** Bumped by `release`: an encoder opened before it settles later without freeing the ranks a new owner holds. */
  generation: number
  buffers: GPUBuffer[]
  /** What `next` answers, written again at each run: its caller reads it at once. */
  readonly run: { buffer: GPUBuffer; index: number }
}

/** The ranks `gone` held, freed. */
function drop(pool: Pool, gone: Owner) {
  const { ranks } = pool
  for (let rank = 0; rank < ranks.length; rank++) if (ranks[rank] === gone) ranks[rank] = undefined
}

/** The open owner of `encoder`, none where it opened none. */
function ownerOf(pool: Pool, encoder: GPUCommandEncoder) {
  const { owners } = pool
  for (let k = 0; k < owners.length; k++)
    if (owners[k].encoder.deref() === encoder) return owners[k]
  return undefined
}

/** The owners kept in place but `gone` and those whose encoder was collected unsettled, which free their ranks. */
function keep(pool: Pool, gone?: Owner) {
  const { owners } = pool
  let kept = 0
  for (let k = 0; k < owners.length; k++) {
    const open = owners[k]
    if (open !== gone && open.encoder.deref()) owners[kept++] = open
    else drop(pool, open)
  }
  owners.length = kept
}

/** Every buffer of the pool retired, its owners and ranks forgotten (`release`). */
function releasePool(pool: Pool, device: GPUDevice, replaced: boolean) {
  // The encoders open now may bind these buffers: `retire` keeps them until those have settled (`frameRetire.ts`).
  for (const buffer of pool.buffers) retire(device, buffer, replaced)
  pool.buffers = []
  pool.generation++
  pool.owners = []
  pool.ranks.length = 0
}

/** The ranks `owner` holds freed once `encoder` settles, unless the pool was released since. A
 *  function of its own: the closure it hands captures its arguments, whose context a function
 *  makes at each call, the runs that register none included — `nextRun` would make one a run. */
function freeAtSettle(pool: Pool, encoder: GPUCommandEncoder, owner: Owner) {
  const opened = pool.generation
  onSettled(encoder, () => {
    if (opened === pool.generation) keep(pool, owner)
  })
}

/** The buffer of the next run of `forEncoder` on `on`, and the run's rank in the pool (`next`). */
function nextRun(pool: Pool, on: GPUDevice, forEncoder: GPUCommandEncoder) {
  if (!isMadeEncoder(forEncoder)) throw new Error('GPU_UNIFORMS_RAW_ENCODER')
  let owner = ownerOf(pool, forEncoder)
  const fresh = !owner
  if (!owner) {
    // Weak: the pool, kept by the view, never holds an encoder (and its commands) alive; one collected unsettled is free.
    keep(pool)
    owner = { encoder: new WeakRef(forEncoder) }
    pool.owners.push(owner)
  }
  const { ranks, run } = pool
  let index = 0
  while (ranks[index] !== undefined) index++
  ranks[index] = owner
  // Registered once the rank is held: an encoder already settled frees it at once, not before it was taken.
  if (fresh) freeAtSettle(pool, forEncoder, owner)
  run.buffer = pool.buffers[index] ??= on.createBuffer({
    label: pool.label,
    size: pool.bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  run.index = index
  return run
}

/**
 * THE UNIFORMS OF THE RUNS OF AN ENCODE, one pool a view: a buffer for each run of an encoder (the
 * runs are encoded before any is submitted). An encoder keeps its buffers until it is submitted or
 * dropped (`onSettled`), so two encoders of a view open at once never overwrite each other; the
 * next encoder takes the lowest buffers no open encoder holds (an image encoded again after a drop
 * starts over). The pool is the view's own, so two views encoding at once never share a buffer.
 * Its owner is made for one device (a view's runs are keyed on the view and its device, `perViewRuns`; the other owners rebuild theirs where the device changes).
 * `release(device)` retires every buffer (this image's commands may still name them): once the encoders open at that moment have settled (`retire`), at once where that device was `replaced`.
 * A run makes nothing: its encoder is found by a loop, its rank in the list of ranks, its answer one record; an encoder makes its owner
 * and the release of its settle.
 */
export function createUniformPool(label: string, bytes: number) {
  const pool: Pool = {
    label,
    bytes,
    owners: [],
    ranks: [],
    generation: 0,
    buffers: [],
    run: { buffer: undefined as unknown as GPUBuffer, index: 0 },
  }
  return {
    /** The buffer of the next run of `forEncoder`, and the run's rank in the pool. The encoder is one an image part made (`createImagePart`): a raw one would never settle and free its ranks. */
    next: (on: GPUDevice, forEncoder: GPUCommandEncoder) => nextRun(pool, on, forEncoder),
    /** Retires every buffer, once the encoders open now have settled, at once where `device` was `replaced`. */
    release: (device: GPUDevice, replaced = false) => releasePool(pool, device, replaced),
  }
}
type UniformPool = ReturnType<typeof createUniformPool>

/** The runs of one owner: the uniform pool of its runs and the cache of their bind groups (`groups`, of the shape the owner names them by). */
export interface Runs<G extends object = GroupCache> {
  uniforms: UniformPool
  groups: G
}

/** The runs of one owner: its uniform pool (`label`, `bytes` a run) and the bind group caches `groups`. */
export function createRuns<G extends object>(label: string, bytes: number, groups: G): Runs<G> {
  return { uniforms: createUniformPool(label, bytes), groups }
}

/** Bind group caches named by pass, none made yet. */
export const namedGroups = (): GroupCache => ({ groups: new Map() })

/**
 * THE RUNS OF A KERNEL, per view: the uniform pool of its runs and the cache of their bind groups
 * (kept while what they bind is the same), made at the view's first run. The state is the view's
 * (`key`) and its device (a replaced device retires the state it held at once), so the views of a device neither overwrite each other's uniforms nor evict each
 * other's groups.
 */
export const perViewRuns = (label: string, bytes: number) =>
  perViewRunsOf(label, bytes, namedGroups)

/** `perViewRuns` whose group caches are `makeGroups`' (a kernel that names its groups by field). */
export function perViewRunsOf<G extends object>(label: string, bytes: number, makeGroups: () => G) {
  const views = new WeakMap<object, Runs<G> & { device: GPUDevice }>()
  /** The view's uniforms retired and its groups forgotten. */
  const release = (key: object, replaced = false) => {
    const held = views.get(key)
    held?.uniforms.release(held.device, replaced)
    views.delete(key)
  }
  return {
    of(key: object, device: GPUDevice) {
      let held = views.get(key)
      if (held && held.device !== device) {
        release(key, true)
        held = undefined
      }
      if (!held) views.set(key, (held = { device, ...createRuns(label, bytes, makeGroups()) }))
      return held
    },
    release,
  }
}
