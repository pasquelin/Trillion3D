import { startModuleWorker } from './besideModule.ts'
import { createPendingAnswers } from './pendingAnswers.ts'

/** A request a pool's worker answers: its id names the answer. */
type Request = { id: number }

/** A request waiting for a worker, with the buffers it hands over and its load rank (`WorkerLane`). */
type Waiting<Q> = { request: Q; transfer: Transferable[]; rank?: (scan: number) => number }

/** A worker and the requests it holds, posted and not yet answered, each by id, true for a long one. */
type Slot = { worker: Worker; held: number; ids: Map<number, boolean> }

/** How a request goes: `long` work — a mesh cut, its levels — never holds every worker,
 *  `signal` withdraws it, and `rank`, read as a worker frees, is its load rank
 *  (`../../geometry/streaming/viewBand.ts`, `loadRank`): the lowest of its queue goes first, send
 *  order between equals; none ranks as the first band, as prudent as asked (`createWorkerPool`).
 *  Every rank a post reads is given its `scan`, one number per post: what each rank reads of the
 *  view is read once for all of them (`../../geometry/work/host.ts`, `viewPerScan`). */
export type WorkerLane = {
  readonly long?: boolean
  readonly signal?: AbortSignal
  readonly rank?: (scan: number) => number
}
/** The rank of a request with none: the first band's at the normal priority (`loadRank(0)`). */
const UNRANKED = 128
/** The scan the last post read its ranks under (`WorkerLane`). */
let scans = 0
/** The place in `queue` of the request to post next: the lowest rank as it stands now — the view
 *  moved since it was asked —, read under the post's `scan`; the first asked of equals. */
function nextWaiting<Q>(queue: Waiting<Q>[], scan: number) {
  let at = 0,
    best = Infinity
  for (let i = 0; i < queue.length; i++) {
    const rank = queue[i].rank?.(scan) ?? UNRANKED
    if (rank < best) {
      best = rank
      at = i
    }
  }
  return at
}

/** A pool's workers and the work they hold: all, the short and the long queued, the long held, and
 *  the answers owed. */
type Pool<Q extends Request, A extends Request> = {
  readonly size: number
  readonly depth: number
  readonly source: URL | string
  readonly refusal: (id: number) => A
  readonly greeting: (() => unknown) | undefined
  readonly slots: Slot[]
  readonly queue: Waiting<Q>[]
  readonly longs: Waiting<Q>[]
  readonly answers: ReturnType<typeof createPendingAnswers<A>>
  longHeld: number
  alive: boolean
  retired: boolean
}

/** A worker's failure breaks the pool: its work in flight and queued answers the refusal. */
function breakPool<Q extends Request, A extends Request>(pool: Pool<Q, A>) {
  if (!pool.alive) return
  pool.alive = false
  pool.queue.length = 0
  pool.longs.length = 0
  pool.longHeld = 0
  for (const slot of pool.slots.splice(0)) slot.worker.terminate()
  pool.answers.refuseAll()
}

/** A retired pool's step: the work it was given before retiring — queued included — goes on to
 *  its workers, a worker left with none stops, and the pool closes once nothing is left. */
function drain<Q extends Request, A extends Request>(pool: Pool<Q, A>) {
  pump(pool)
  for (let i = pool.slots.length - 1; i >= 0; i--)
    if (!pool.slots[i].held) pool.slots.splice(i, 1)[0].worker.terminate()
  if (!pool.answers.size) breakPool(pool)
}

/** What follows a request leaving a worker: the next posted, or the retired pool drained. */
const next = <Q extends Request, A extends Request>(pool: Pool<Q, A>) =>
  pool.retired ? drain(pool) : pump(pool)

function receive<Q extends Request, A extends Request>(pool: Pool<Q, A>, slot: Slot, answer: A) {
  slot.held--
  if (slot.ids.get(answer.id)) pool.longHeld--
  slot.ids.delete(answer.id)
  pool.answers.answer(answer)
  next(pool)
}

function spawn<Q extends Request, A extends Request>(pool: Pool<Q, A>) {
  const slot: Slot = { worker: startModuleWorker(pool.source), held: 0, ids: new Map() }
  slot.worker.onmessage = (event: MessageEvent) => receive(pool, slot, event.data as A)
  slot.worker.onerror = () => breakPool(pool)
  slot.worker.onmessageerror = () => breakPool(pool)
  const hello = pool.greeting?.()
  if (hello !== undefined) slot.worker.postMessage(hello)
  pool.slots.push(slot)
  return slot
}

/** The worker the next request goes to: the one holding least while under `depth`, else a new one
 *  while the pool has room, else none — the request waits. Long work holds `size` workers at most,
 *  and short work finding every worker held, one of them by long work, starts one past `size`: a
 *  short request waits for a short one at most, never for a long one. */
function nextSlot<Q extends Request, A extends Request>(pool: Pool<Q, A>, long: boolean) {
  if (long && pool.longHeld >= pool.size) return undefined
  let best: Slot | undefined
  for (const slot of pool.slots)
    if (slot.held < pool.depth && slot.held < (best?.held ?? Infinity)) best = slot
  const room = pool.size + (!long && pool.longHeld > 0 ? 1 : 0)
  if (best?.held === 0 || pool.slots.length >= room) return best
  return spawn(pool)
}

/** Hands the queued work of `queue` to the workers that can take it; false once the pool broke. */
function post<Q extends Request, A extends Request>(
  pool: Pool<Q, A>,
  queue: Waiting<Q>[],
  long: boolean,
) {
  const scan = ++scans
  while (pool.alive && queue.length) {
    let slot: Slot | undefined
    try {
      slot = nextSlot(pool, long)
    } catch {
      // A worker the platform cannot start — no `Worker`, a module refused — breaks the pool.
      breakPool(pool)
      return false
    }
    if (!slot) return true
    const waiting = queue.splice(nextWaiting(queue, scan), 1)[0]
    try {
      slot.worker.postMessage(waiting.request, waiting.transfer)
    } catch {
      breakPool(pool)
      return false
    }
    slot.held++
    slot.ids.set(waiting.request.id, long)
    if (long) pool.longHeld++
  }
  return pool.alive
}

/** Hands the queued work to the workers that can take it, the short before the long. */
function pump<Q extends Request, A extends Request>(pool: Pool<Q, A>) {
  if (post(pool, pool.queue, false)) post(pool, pool.longs, true)
}

/** The request `id` withdrawn, answered `refusal`: queued, it leaves its queue; posted, its worker
 *  stops — and the requests it held answer the refusal too —, the pool living on. */
function withdraw<Q extends Request, A extends Request>(pool: Pool<Q, A>, id: number) {
  for (const queue of [pool.queue, pool.longs]) {
    const at = queue.findIndex((waiting) => waiting.request.id === id)
    if (at < 0) continue
    queue.splice(at, 1)
    pool.answers.answer(pool.refusal(id))
    return
  }
  const at = pool.slots.findIndex((slot) => slot.ids.has(id))
  if (at < 0) return
  const [slot] = pool.slots.splice(at, 1)
  slot.worker.terminate()
  for (const [held, long] of slot.ids) {
    if (long) pool.longHeld--
    pool.answers.answer(pool.refusal(held))
  }
  next(pool)
}

/** `request` sent to `pool` under `id`, `transfer` handed over with it, as `lane` says: answered
 *  `refusal` at once by a pool broken or retired, or once `lane.signal` aborted it. */
function submitTo<Q extends Request, A extends Request>(
  pool: Pool<Q, A>,
  id: number,
  request: Omit<Q, 'id'>,
  transfer: Transferable[],
  lane: WorkerLane,
) {
  const { long = false, signal, rank } = lane
  if (!pool.alive || pool.retired || signal?.aborted) return Promise.resolve(pool.refusal(id))
  return new Promise<A>((resolve) => {
    const abort = () => withdraw(pool, id)
    signal?.addEventListener('abort', abort, { once: true })
    pool.answers.expect(id, (answer) => {
      signal?.removeEventListener('abort', abort)
      resolve(answer)
    })
    ;(long ? pool.longs : pool.queue).push({ request: { ...request, id } as Q, transfer, rank })
    pump(pool)
  })
}

/** The workers `pool` may hold, `size`, started ahead of any request (`createWorkerPool`, `warm`):
 *  a worker the platform cannot start breaks the pool, as a request's would. */
function warmPool<Q extends Request, A extends Request>(pool: Pool<Q, A>) {
  try {
    while (pool.alive && !pool.retired && pool.slots.length < pool.size) spawn(pool)
  } catch {
    breakPool(pool)
  }
}

/**
 * THE ENGINE'S WORKER HOST: a bounded pool of module workers on `source`, the rest queued in send
 * order, the short requests before the long ones. Browser adapter: this is the only file of the
 * page work that constructs a `Worker`. A worker is started by the first request that finds none to
 * take it, or ahead of any by `warm`; each is posted `greeting`'s message first, when it has one —
 * what every task it runs would otherwise read and compile on its own.
 *
 * `depth` is how many requests a worker holds at once. One spreads the work over the pool, each
 * request going to a worker that is free; a pool of one with no bound posts every request at once,
 * so its worker runs them back to back, in send order, with no round trip between two.
 *
 * Long work (`WorkerLane.long`) holds `size` workers at most, and a short request that finds every
 * worker held, one by long work, starts one past `size`: a field's plan never waits for the cuts a
 * cold store makes again. That worker is the pool's cost — a thread and its memory, started only
 * then. A request with a `signal` is withdrawn by its abort (`withdraw`).
 *
 * A worker that fails — no module, a start refused, an error later — breaks the pool: the work in
 * flight and queued answers `refusal`, and so does everything submitted after it. Its caller runs
 * the same task on the main thread for that answer, so a broken pool loses no work.
 */
export function createWorkerPool<Q extends Request, A extends Request>(options: {
  source: URL | string
  size: number
  depth: number
  refusal: (id: number) => A
  greeting?: () => unknown
}) {
  const { size, depth, source, refusal, greeting } = options
  const pool: Pool<Q, A> = {
    ...{ size, depth, source, refusal, greeting, slots: [], queue: [], longs: [] },
    ...{ answers: createPendingAnswers(refusal), longHeld: 0, alive: true, retired: false },
  }
  let nextId = 1
  return {
    get alive() {
      return pool.alive
    },
    get workers() {
      return pool.size
    },
    /** The answers it owes: the work it was given, queued and in flight. */
    get owed() {
      return pool.answers.size
    },
    /** The requests queued, no worker holding them yet. */
    get waiting() {
      return pool.queue.length + pool.longs.length
    },
    /** `request` sent under the next id, `transfer` handed over with it, as `lane` says. */
    submit: (request: Omit<Q, 'id'>, transfer: Transferable[] = [], lane: WorkerLane = {}) =>
      submitTo(pool, nextId++, request, transfer, lane),
    /** Starts the workers the pool may hold, `size`, ahead of any request: a worker's code arrives
     *  and its greeting is read before its first task. A worker the platform cannot start breaks
     *  the pool, as a request's would. */
    warm: () => warmPool(pool),
    /** Posts `greeting`'s message, now that it has one, to the workers started before it had:
     *  a worker started after reads it at its start. */
    greet() {
      const hello = greeting?.()
      if (hello === undefined) return
      for (const slot of pool.slots) slot.worker.postMessage(hello)
    },
    /** Closes the pool without cutting the work it was given, queued or in flight: it takes no
     *  more, finishes that, and its workers stop as they run out of it. */
    retire() {
      pool.retired = true
      drain(pool)
    },
    /** Closes the pool now: its workers stop, and the work it holds answers `refusal`. */
    close() {
      breakPool(pool)
    },
  }
}
