import { textureBytesOf } from './textureBytes.ts'

const LABEL_NONE = 'unlabeled'

/** The code a budget's refusal carries (`checkAllocation`): the limit's, never the device's. */
export const BUDGET_EXCEEDED = 'GPU_BUDGET_EXCEEDED'

/** A budget's refusal of an allocation: its `code`, never its message, says what it is;
 *  `shortfall` the bytes the limit lacked for it, at least what room must come back before the
 *  same allocation is admitted (`Infinity` for a limit that is no number); `requested` the bytes
 *  it asked (`Infinity` when unsaid). */
export class GpuBudgetExceeded extends Error {
  readonly code = BUDGET_EXCEEDED
  readonly shortfall: number
  readonly requested: number
  constructor(message: string, shortfall = Infinity, requested = Infinity) {
    super(message)
    this.shortfall = shortfall
    this.requested = requested
  }
}

/** One snapshot of a ledger (`GpuDeviceLedger.snapshot`). */
export interface GpuDeviceLedgerSnapshot {
  /** Live bytes, every allocation included. */
  bytes: number
  /** The same bytes by label, heaviest first. */
  byLabel: Record<string, number>
  /** Textures of a format outside the table, counted as zero bytes. */
  unknownFormats: number
  /** Live allocations. */
  live: number
}

/** A session budget's check of one allocation (`GpuDeviceLedger.observeAdmission`). */
export type Admission = (bytes: number, label: string, tentative: boolean) => void

/** Device subset the ledger observes: what a fake test device provides. */
export type LedgerDevice = Pick<GPUDevice, 'createTexture' | 'createBuffer'>

/** What a ledger keeps (`deviceLedger.ts`): its options, the live allocations and their sums, the
 *  terminal refusal, the budgets and transactions observing it, the snapshot held. */
export type LedgerBooks = {
  counts?: (label: string | undefined) => boolean
  base?: { readonly bytes: number; snapshot(): GpuDeviceLedgerSnapshot }
  /** The ceiling on live bytes, read at each allocation; `undefined` when the owner set none. */
  limit?: () => number | undefined
  /** Each allocation counted, by its resource: its label, its bytes, and whether it is held by
   *  design between its holder's uses (`declareHeld`). */
  live: Map<object, { label: string; bytes: number; held?: boolean }>
  /** The live allocations' bytes and count by label, kept as each is made and destroyed: what a
   *  snapshot sums (`ledgerSnapshot`), never the allocations one by one. */
  labels: Map<string, { bytes: number; count: number }>
  /** What the teardowns of the sessions over this ledger forgot, bytes by label, since it was
   *  installed (`ledgerSweep`): its own sessions' sweeps', and those of the ledgers it is the base
   *  of. */
  forgotten: Map<string, number>
  unknownFormats: number
  liveBytes: number
  refusal: Error | undefined
  tentative: number
  /** Bytes counted as gone though still live: those the allocation in hand replaces
   *  (`GpuDeviceLedger.replacing`), freed once it is made and filled; the limit admits as if they
   *  were already gone. */
  replacing: number
  /** Bytes retired and not yet destroyed (`GpuDeviceLedger.retiring`, `frameRetire.ts`): given back
   *  once the image that may still bind them is submitted, so the limit admits an allocation as if
   *  they were already gone. Counted in `liveBytes` until then. */
  retiring: number
  admissions: Set<Admission>
  transactions: Set<Set<{ destroy(): void }>>
  /** The snapshot is read every host frame, held frame included: it is rebuilt only after an
   *  allocation or a destroy, its own or its base's, never in a still scene. */
  held: GpuDeviceLedgerSnapshot | undefined
  heldBase: GpuDeviceLedgerSnapshot | undefined
}

/** Admits `bytes` under `label` against the limit and the observing budgets, or throws. The label
 *  is the descriptor's, as the engine wrote it: a shared allocation carries its own label to every
 *  session budget it crosses, and so does a tentative one its tentativeness — made under this
 *  ledger's `tentative`, or under its base's — so no budget it crosses is refused. */
export function checkAllocation(books: LedgerBooks, bytes: number, label: string, held = false) {
  const soft = held || books.tentative > 0
  const total =
    books.liveBytes + (books.base?.bytes ?? 0) + bytes - books.replacing - books.retiring
  const ceiling = books.limit?.()
  if (ceiling !== undefined && (!Number.isFinite(ceiling) || total > ceiling)) {
    const error = new GpuBudgetExceeded(
      `${BUDGET_EXCEEDED}: requested=${bytes}, label=${label}, held=${total - bytes}, limit=${ceiling}; heaviest: ${heaviest(books)}`,
      Number.isFinite(ceiling) ? total - ceiling : Infinity,
      bytes,
    )
    if (!soft) books.refusal = error
    throw error
  }
  try {
    for (const admission of books.admissions) admission(bytes, label, soft)
  } catch (error) {
    if (!soft) books.refusal = error as Error
    throw error
  }
}

/** The labels of `snapshot` that hold the most, heaviest first, each with its bytes: what a refusal
 *  names, so the page that reads it sees where the budget went, and what a loss of the device names
 *  (`../../frame/io/lost.ts`). */
const HEAVIEST_NAMED = 8
export const heaviestLabels = (snapshot: GpuDeviceLedgerSnapshot) =>
  Object.entries(snapshot.byLabel).slice(0, HEAVIEST_NAMED)
const heaviest = (books: LedgerBooks) =>
  heaviestLabels(ledgerSnapshot(books))
    .map(([label, bytes]) => `${label}=${bytes}`)
    .join(', ')

/** Counts `resource` until its `destroy`, in every transaction open. */
function track<T extends { destroy(): void }>(
  books: LedgerBooks,
  resource: T,
  label: string,
  bytes: number,
) {
  books.live.set(resource, { label, bytes })
  books.liveBytes += bytes
  const sum = books.labels.get(label)
  if (sum) {
    sum.bytes += bytes
    sum.count++
  } else books.labels.set(label, { bytes, count: 1 })
  for (const transaction of books.transactions) transaction.add(resource)
  books.held = undefined
  const destroy = resource.destroy
  resource.destroy = function (this: T) {
    if (books.live.delete(resource)) {
      books.liveBytes -= bytes
      const sum = books.labels.get(label)!
      sum.bytes -= bytes
      if (!--sum.count) books.labels.delete(label)
      books.held = undefined
    }
    return destroy.call(this)
  }
  return resource
}

/** The device's `createTexture` and `createBuffer`, made to admit and count what they make. */
export function observeCreates(device: LedgerDevice, books: LedgerBooks) {
  const { counts, limit } = books
  const createTexture = device.createTexture.bind(device)
  const createBuffer = device.createBuffer.bind(device)
  device.createTexture = (descriptor) => {
    if (counts && !counts(descriptor.label)) return createTexture(descriptor)
    const bytes = textureBytesOf(descriptor)
    const label = descriptor.label ?? LABEL_NONE
    if (bytes === null && (limit || books.admissions.size)) {
      // Notify active session budgets too; no unknown shared allocation can bypass them.
      checkAllocation(books, Infinity, label)
      books.refusal = new Error('GPU_BUDGET_UNKNOWN_FORMAT')
      throw books.refusal
    }
    checkAllocation(books, bytes ?? 0, label)
    if (bytes === null) books.unknownFormats++
    return track(books, createTexture(descriptor), label, bytes ?? 0)
  }
  device.createBuffer = (descriptor) => {
    if (counts && !counts(descriptor.label)) return createBuffer(descriptor)
    const label = descriptor.label ?? LABEL_NONE
    checkAllocation(books, descriptor.size, label)
    return track(books, createBuffer(descriptor), label, descriptor.size)
  }
}

/** Destroys those of `resources` the ledger still counts. */
function destroyLive(books: LedgerBooks, resources: Iterable<object>) {
  for (const resource of [...resources])
    if (books.live.has(resource)) (resource as { destroy(): void }).destroy()
}

/** `resource`, one the ledger counts, is held by design between its holder's uses
 *  (`heldBuffers.ts`) while `held`, and a close's sweep frees it as what it is there for, never as
 *  a leak; taken out of the hold (`held` false), it is its taker's again, and a sweep that finds it
 *  names it forgotten. */
export function declareHeld(books: LedgerBooks, resource: object, held = true) {
  const entry = books.live.get(resource)
  if (entry) entry.held = held
}

/** An allocation a session's teardown forgot, as its close's sweep found it. */
export type Forgotten = { label: string; bytes: number }

/** `bytes` more forgotten under `label` in `forgotten`, a label of no bytes kept all the same (a
 *  texture of a format the table lacks). */
const tally = (forgotten: Map<string, number>, label: string, bytes: number) =>
  forgotten.set(label, (forgotten.get(label) ?? 0) + bytes)

/**
 * Destroys every allocation the ledger still counts — its own, never its base's —: what is held by
 * design between uses (`declareHeld`), which a close is there to free, and anything else, which a
 * teardown forgot: those it returns, by label and bytes, tallied in `forgotten` of these books and
 * of `under`, its base's (`GpuDeviceLedger.sweep`).
 */
export function ledgerSweep(books: LedgerBooks, under?: LedgerBooks) {
  const forgotten: Forgotten[] = []
  for (const [resource, { label, bytes, held }] of [...books.live]) {
    if (!held) {
      forgotten.push({ label, bytes })
      tally(books.forgotten, label, bytes)
      if (under) tally(under.forgotten, label, bytes)
    }
    ;(resource as { destroy(): void }).destroy()
  }
  return forgotten
}

/** The allocations made from now on, destroyed together by `rollback` unless `commit` keeps them. */
export function ledgerTransaction(books: LedgerBooks) {
  const resources = new Set<{ destroy(): void }>()
  let active = true
  books.transactions.add(resources)
  return {
    commit() {
      active = false
      books.transactions.delete(resources)
    },
    rollback() {
      if (!active) return
      active = false
      books.transactions.delete(resources)
      destroyLive(books, resources)
    },
  }
}

/** The ledger's sums with its base's, rebuilt only when either moved: from the sums by label
 *  (`LedgerBooks.labels`), so a snapshot after each allocation of a scene that makes thousands —
 *  each mesh's tables as it lands (#1677) — costs the labels, never the allocations. */
export function ledgerSnapshot(books: LedgerBooks): GpuDeviceLedgerSnapshot {
  const under = books.base?.snapshot()
  if (books.held && books.heldBase === under) return books.held
  books.heldBase = under
  const sums = new Map<string, number>(under ? Object.entries(under.byLabel) : [])
  const bytes = (under?.bytes ?? 0) + books.liveBytes
  for (const [label, sum] of books.labels) sums.set(label, (sums.get(label) ?? 0) + sum.bytes)
  const byLabel = Object.fromEntries([...sums].sort((a, b) => b[1] - a[1]))
  return (books.held = {
    bytes,
    byLabel,
    unknownFormats: books.unknownFormats + (under?.unknownFormats ?? 0),
    live: books.live.size + (under?.live ?? 0),
  })
}
