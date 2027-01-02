/**
 * Allocation ledger of a WebGPU device: every texture and buffer created, their bytes computed
 * from the descriptor, returned on destroy. WebGPU does not publish occupied memory; this ledger
 * is the only sum that depends on no subsystem, and a buffer never destroyed stays counted
 * here — that is intended, a leak is read here before it is read elsewhere.
 *
 * It is installed once per device, on the instance, before the engine's first allocation; a
 * second call returns the same ledger. A session's ledger sits on its handle; the shared device's
 * counts only what names no session — the caches every session shares — and the session's
 * snapshot carries it, so that each allocation is counted once. A texture of a format unknown to the table counts zero
 * bytes and increments `unknownFormats`: a total that carries any is not a proof.
 */
import { joined, type JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  BUDGET_EXCEEDED,
  checkAllocation,
  declareHeld,
  ledgerSnapshot,
  ledgerSweep,
  ledgerTransaction,
  observeCreates,
  type Admission,
  type Forgotten,
  type GpuBudgetExceeded,
  type GpuDeviceLedgerSnapshot,
  type LedgerBooks,
  type LedgerDevice,
} from './ledgerBooks.ts'

export interface GpuDeviceLedger extends JoinedObject {
  snapshot(): GpuDeviceLedgerSnapshot
  readonly bytes: number
  /** Bytes the limit still admits beside `bytes`, those counted as gone though still live
   *  (`replacing`, `retiring`) given back (negative past it, none when it is not finite);
   *  unbounded without a limit, or while the limit answers none. A caller with a smaller fallback
   *  asks no more than this, and its allocation is never refused. */
  readonly room: number
  /** Terminal admission refusal: a session cannot present a fallback that omits the resource. Its
   *  message names the refused allocation by label, beside its bytes, the bytes held and the limit. */
  readonly refusal: Error | undefined
  /** `check` admits each allocation this ledger counts, by bytes; the label names it in a refusal,
   *  and `tentative` says the allocation is made under `tentative`: a refusal of it is no session's. */
  observeAdmission(check: Admission): () => void
  releaseAdmission(): void
  /** Runs `build` — synchronous — for a caller with a smaller fallback: an allocation past the
   *  limit throws as ever, but the session is not refused for it (`refusal` stays as it was). */
  tentative<T>(build: () => T): T
  /** Runs `build` — synchronous — for an allocation that replaces `bytes` the caller frees once it
   *  is filled — a pool drawn again, its pages copied over —: the limit admits it beside what is
   *  held less those bytes, the state the replacement leaves, never the moment both live. */
  replacing<T>(bytes: number, build: () => T): T
  /** `resource` retired (`../core/frameRetire.ts`, `retire`): its bytes — as this ledger counts
   *  it, else the bytes it declares (`declared`, a set of resources destroyed together) — are given
   *  back to the limit's admissions until it is destroyed (`retired`), though still counted live:
   *  what is made in its place before the submit that frees it is admitted as the state that
   *  submit leaves. The bytes recorded. */
  retiring(resource: object, declared?: number): number
  /** A retirement of `bytes` (`retiring`) destroyed: they are live no more. */
  retired(bytes: number): void
  transaction(): { commit(): void; rollback(): void }
  /** `resource`, one this ledger counts, is held by design between its holder's uses
   *  (`heldBuffers.ts`) while `held` (true by default): the close's sweep frees it as what it is
   *  there for, never as a leak; out of the hold, a sweep names it forgotten. */
  declareHeld(resource: object, held?: boolean): void
  /** Destroys every allocation this ledger still counts — never its base's — and returns those a
   *  teardown forgot, by label and bytes: all but what is held by design (`declareHeld`), which a
   *  session's handle closing gives back as its purpose. They are tallied in `forgotten`, its own
   *  and its base's. */
  sweep(): Forgotten[]
  /** What the teardowns of the sessions over this ledger forgot since it was installed, bytes by
   *  label (`sweep`): a session's own, or every session's on the device whose base it is. */
  readonly forgotten: ReadonlyMap<string, number>
}

const ledgers = new WeakMap<LedgerDevice, GpuDeviceLedger>()
/** The books behind each ledger: a sweep tallies what it found forgotten in its base's too. */
const booksOf = new WeakMap<GpuDeviceLedger, LedgerBooks>()

/** Installs the ledger on the device — a session's handle, above its tags: it counts by the labels
 *  the engine wrote — or returns the one already there. `counts` keeps the allocations it counts
 *  (all by default); `base`, another ledger, is carried in each snapshot. */
export function installGpuDeviceLedger(
  device: LedgerDevice,
  options: {
    counts?: (label: string | undefined) => boolean
    base?: GpuDeviceLedger
    limit?: () => number | undefined
  } = {},
): GpuDeviceLedger {
  const existing = ledgers.get(device)
  if (existing) return existing
  const { base, limit } = options
  const books: LedgerBooks = {
    ...options,
    live: new Map(),
    labels: new Map(),
    forgotten: new Map(),
    unknownFormats: 0,
    liveBytes: 0,
    refusal: undefined,
    tentative: 0,
    replacing: 0,
    retiring: 0,
    admissions: new Set(),
    transactions: new Set(),
    held: undefined,
    heldBase: undefined,
  }
  const check = (bytes: number, label: string, held = false) =>
    checkAllocation(books, bytes, label, held)
  const unobserve = limit ? base?.observeAdmission(check) : undefined
  observeCreates(device, books)
  const ledger = ledgerOver(books, base, unobserve)
  ledgers.set(device, ledger)
  booksOf.set(ledger, books)
  return ledger
}

/** The ledger's face over `books`, `base` its base and `unobserve` its release from it. */
function ledgerOver(
  books: LedgerBooks,
  base: GpuDeviceLedger | undefined,
  unobserve: (() => void) | undefined,
): GpuDeviceLedger {
  const { limit, admissions } = books
  const ledger: GpuDeviceLedger = joined({
    get bytes() {
      return books.liveBytes + (base?.bytes ?? 0)
    },
    get room() {
      const ceiling = limit?.()
      if (ceiling === undefined) return Infinity
      return Number.isFinite(ceiling)
        ? ceiling - ledger.bytes + books.replacing + books.retiring
        : 0
    },
    get refusal() {
      return books.refusal ?? base?.refusal
    },
    observeAdmission(admission) {
      admissions.add(admission)
      return () => {
        admissions.delete(admission)
        if (!admissions.size && !limit) books.refusal = undefined
      }
    },
    releaseAdmission() {
      unobserve?.()
    },
    tentative(build) {
      books.tentative++
      try {
        // The base's own admissions, other sessions' limits, are tentative too: the base hands its
        // tentativeness to every budget it checks a shared allocation against (`check`).
        return base ? base.tentative(build) : build()
      } finally {
        books.tentative--
      }
    },
    replacing(bytes, build) {
      books.replacing += bytes
      try {
        return build()
      } finally {
        books.replacing -= bytes
      }
    },
    retiring(resource, declared = 0) {
      const bytes = books.live.get(resource)?.bytes ?? declared
      books.retiring += bytes
      return bytes
    },
    retired(bytes) {
      books.retiring -= bytes
    },
    transaction: () => ledgerTransaction(books),
    declareHeld: (resource, held) => declareHeld(books, resource, held),
    sweep: () => ledgerSweep(books, base && booksOf.get(base)),
    get forgotten() {
      return books.forgotten
    },
    snapshot: () => ledgerSnapshot(books),
  })
  return ledger
}

/** A device's ledger, or `undefined` until one is installed on it. */
export const gpuDeviceLedgerOf = (device: LedgerDevice | undefined) =>
  device ? ledgers.get(device) : undefined

/** Bytes the device's ledger still admits (`GpuDeviceLedger.room`): unbounded without a ledger. */
export const ledgerRoom = (device: LedgerDevice | undefined) =>
  gpuDeviceLedgerOf(device)?.room ?? Infinity

/** `build` as the replacement of `bytes` (`GpuDeviceLedger.replacing`); as is without a ledger. */
export const ledgerReplacing = <T>(
  device: LedgerDevice | undefined,
  bytes: number,
  build: () => T,
): T => {
  const ledger = gpuDeviceLedgerOf(device)
  return ledger ? ledger.replacing(bytes, build) : build()
}

/** Whether `error` is a budget's refusal (`checkAllocation`), by its code: the limit, never the
 *  device. */
export const budgetRefused = (error: unknown): error is GpuBudgetExceeded =>
  (error as { code?: unknown } | null)?.code === BUDGET_EXCEEDED

/** `build` run tentatively on the device's ledger (`GpuDeviceLedger.tentative`), or as is without
 *  one. */
export const ledgerTentative = <T>(device: LedgerDevice | undefined, build: () => T): T => {
  const ledger = gpuDeviceLedgerOf(device)
  return ledger ? ledger.tentative(build) : build()
}

/** Roll back only resources made synchronously by this construction, never across an await. */
export function constructGpuResources<T>(device: LedgerDevice | undefined, build: () => T): T {
  const allocation = gpuDeviceLedgerOf(device)?.transaction()
  try {
    return build()
  } catch (error) {
    allocation?.rollback()
    throw error
  } finally {
    allocation?.commit()
  }
}

/** An allocation a view holds and gives back: its bytes, and the means of returning them. */
export interface HeldAllocation {
  readonly bytes: number
  dispose(): void
}

/**
 * An optional allocation the device's budget may refuse, the one admission sequence every such view makes: `make` built
 * tentatively, as the replacement of the `held` allocation, whose bytes it gives back, where the room holds the `asked` bytes
 * past them — `{ value }` —, made as one construction that rolls back whole if it throws (`constructGpuResources`); else `{ why }`, naming `what`: no room, or the budget refused it. Any other error is thrown.
 * The `held` allocation is disposed whichever answers, a throw included.
 */
export function ledgerAdmitted<T>(
  device: LedgerDevice | undefined,
  {
    held,
    asked,
    what,
    make,
  }: { held?: HeldAllocation; asked: number; what: string; make: () => T },
): { value?: T; why?: string } {
  try {
    if (asked - (held?.bytes ?? 0) > ledgerRoom(device))
      return { why: `the memory budget leaves no room for ${what}` }
    try {
      return {
        value: ledgerTentative(device, () =>
          ledgerReplacing(device, held?.bytes ?? 0, () => constructGpuResources(device, make)),
        ),
      }
    } catch (error) {
      if (budgetRefused(error)) return { why: `the memory budget refused ${what}` }
      throw error
    }
  } finally {
    held?.dispose()
  }
}
