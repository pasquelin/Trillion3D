/**
 * A MESH'S CUT SHARED BY THE PAGE WORKERS: one worker leads it (`leadSharedCut`), the others help
 * (`helpSharedCut`), each over its own climb of the same source (`ShareClimb`, the module's
 * `cut_share_*`, `geometry-rust/src/runtime/shared.rs`). Every climb reads the source and cuts
 * level 0 itself — a cut in one level has its spatial parts as its one level's groups, and level 0
 * is what they share —; then, level by level, the leader deals the level's groups, one at a time, to the
 * helpers that ask and reduces the rest itself, and every climb takes every group's reduction in
 * the groups' order. Each group reduces alone, over what the levels below left, which every climb
 * holds the same: the cut the leader finishes is the one it would cut alone, to the bit.
 *
 * The leader never waits for a helper to start: one that joins late is handed the levels already
 * taken and takes them again, one that never starts is never counted on, and one that fails hands
 * its group back. A helper asks for the source once it starts, and the leader hands it only while
 * it cuts, answered between its steps: the queue of a helper not yet started holds no source, and
 * one started after the cut begins nothing. Where the thread shares memory (`crossOriginIsolated`),
 * the source is copied once into shared memory at the first ask, every helper that asks given that
 * one copy; a flag there says the cut is made, so a helper that reads it late begins nothing.
 * Elsewhere each helper that asks is given a copy of its own. The leader always ends by dismissing
 * every helper (`dismissHelpers`).
 */

/** One worker's climb of a shared cut: the next level planned — its group count, 0 once every
 *  level is built —, a group of it reduced, its bytes; every group's reductions taken, in order;
 *  the cut finished once climbed; or let go unfinished. */
export interface ShareClimb<T> {
  plan(): number
  reduce(group: number): Uint8Array<ArrayBuffer>
  take(written: Uint8Array): void
  finish(): T
  drop(): void
}

/** What the leader tells a helper: the source the cut is made of, the levels already taken, a
 *  group to reduce, the level just taken, or that the cut is made. */
type ToHelper =
  | { readonly kind: 'source'; readonly source: ArrayBuffer }
  | { readonly kind: 'shared'; readonly source: SharedArrayBuffer; readonly bytes: number }
  | { readonly kind: 'levels'; readonly written: readonly Uint8Array[] }
  | { readonly kind: 'reduce'; readonly group: number }
  | { readonly kind: 'take'; readonly written: Uint8Array }
  | { readonly kind: 'done' }

/** What a helper tells the leader: it started and asks for the source, it joins, a group it
 *  reduced, or it failed. */
type ToLeader =
  | { readonly kind: 'ready' }
  | { readonly kind: 'join' }
  | { readonly kind: 'reduced'; readonly group: number; readonly written: Uint8Array }
  | { readonly kind: 'failed' }

/** A port's next turn of the event loop, unclamped (a timer nested five deep waits 4 ms): the
 *  messages the ports hold meanwhile are read. */
function nextTurn() {
  const channel = new MessageChannel()
  return new Promise<void>((resolve) => {
    channel.port1.onmessage = () => {
      channel.port1.close()
      resolve()
    }
    channel.port2.postMessage(null)
  })
}

/** Whether this thread may hand memory to another: a page isolated from other origins. */
export const sharesMemory = () => globalThis.crossOriginIsolated === true

/** The bytes of shared memory before the source: the flag that says the cut is made. */
const FLAG_BYTES = 4

/** `source` copied into shared memory after its flag, the cut not made. */
function sharedCopy(source: ArrayBuffer) {
  const shared = new SharedArrayBuffer(FLAG_BYTES + source.byteLength)
  new Uint8Array(shared, FLAG_BYTES).set(new Uint8Array(source))
  return shared
}

/** Tells every helper on `ports` that the cut is made, and lets the ports go. */
export function dismissHelpers(ports: readonly MessagePort[]) {
  for (const port of ports) {
    port.postMessage({ kind: 'done' } satisfies ToHelper)
    port.close()
  }
}

/** The bytes of `parts` one after the other. */
function joined(parts: readonly Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** A helper as the leader knows it: joined — its climb at the leader's level —, the group it
 *  reduces, or failed. */
type Helper = { joined: boolean; group?: number; failed: boolean }

/** The level the leader climbs: each group's reduction, the next group to deal, the groups a
 *  failed helper handed back, and the groups not yet reduced. */
type Level = { results: (Uint8Array | undefined)[]; next: number; returned: number[]; left: number }

/**
 * Leads the shared cut of the packed `source`, its helpers on `ports`: its climb begun (`begin`),
 * every level's groups dealt to the helpers that ask, the rest reduced here, every level taken here
 * and by every helper joined; then the cut finished here and every helper dismissed, whatever
 * happened. `source` is copied here, on the leader's worker, never on the main thread, for the
 * helpers that ask: once into shared memory at the first ask where `shared`, else once each.
 * Undefined where `begin` gives no climb.
 */
export async function leadSharedCut<T>(
  begin: () => ShareClimb<T> | undefined | Promise<ShareClimb<T> | undefined>,
  ports: readonly MessagePort[],
  source: ArrayBuffer,
  shared = sharesMemory(),
): Promise<T | undefined> {
  const lead = new Lead(ports, source, shared)
  ports.forEach((port, h) => {
    port.onmessage = ({ data }: MessageEvent<ToLeader>) => lead.hear(h, port, data)
  })
  let climb: ShareClimb<T> | undefined
  try {
    // The helpers already started are handed the source before this climb cuts its level 0.
    if (ports.length) await nextTurn()
    climb = await begin()
    if (!climb) return undefined
    await lead.climbLevels(climb)
    // A finish the arena refuses before it takes the handle drops it; unawaited, so the helpers
    // are dismissed as the finish's own reads run, not after them.
    const finished = climb
    return Promise.resolve(finished.finish()).catch((error: unknown) => {
      finished.drop()
      throw error
    })
  } catch (error) {
    climb?.drop()
    throw error
  } finally {
    if (lead.memory) Atomics.store(new Int32Array(lead.memory, 0, 1), 0, 1)
    dismissHelpers(ports)
  }
}

/** The leader's side of a shared cut (`leadSharedCut`): its helpers on `ports`, the level it
 *  climbs, the levels taken so far, and the source it hands the helpers that ask. */
class Lead {
  /** Every level taken so far, its reductions in its groups' order, for the helpers that may still
   *  join: none once every helper joined or failed (`settled`). */
  readonly log: Uint8Array[] = []
  level: Level = { results: [], next: 0, returned: [], left: 0 }
  /** Wakes the leader waiting for a helper's word (`woken`). */
  wake: (() => void) | undefined
  /** The source in shared memory, copied at the first ask where `shared`. */
  memory: SharedArrayBuffer | undefined
  readonly helpers: Helper[]
  readonly ports: readonly MessagePort[]
  readonly source: ArrayBuffer
  readonly shared: boolean
  constructor(ports: readonly MessagePort[], source: ArrayBuffer, shared: boolean) {
    this.ports = ports
    this.source = source
    this.shared = shared
    this.helpers = ports.map((): Helper => ({ joined: false, failed: false }))
  }
  /** Settles at a helper's next word. */
  woken() {
    return new Promise<void>((resolve) => (this.wake = resolve))
  }
  /** The next group to reduce: one a failed helper handed back, else the next not dealt. */
  claim() {
    const { level } = this
    return level.returned.pop() ?? (level.next < level.results.length ? level.next++ : undefined)
  }
  /** Group `group`'s reduction kept, counted once whoever reduced it. */
  record(group: number, written: Uint8Array) {
    if (this.level.results[group] === undefined) this.level.left--
    this.level.results[group] = written
  }
  /** Whether helper `h` joined and has not failed: it takes every level and may be dealt a group. */
  active(h: number) {
    return this.helpers[h].joined && !this.helpers[h].failed
  }
  /** Whether no helper may join any more: each joined or failed. */
  settled() {
    return this.helpers.every((helper) => helper.joined || helper.failed)
  }
  /** The next group dealt to `helper` on `port`, if one is left. */
  deal(helper: Helper, port: MessagePort) {
    const group = this.claim()
    helper.group = group
    if (group !== undefined) port.postMessage({ kind: 'reduce', group } satisfies ToHelper)
  }
  /** The source handed to a helper that asks for it: the one shared copy, else a copy its own. */
  handSource(port: MessagePort) {
    const { source } = this
    if (this.shared) {
      this.memory ??= sharedCopy(source)
      const bytes = source.byteLength
      return port.postMessage({ kind: 'shared', source: this.memory, bytes } satisfies ToHelper)
    }
    const copy = source.slice(0)
    port.postMessage({ kind: 'source', source: copy } satisfies ToHelper, [copy])
  }
  /** What helper `h` tells on `port`: it asks for the source, joins, reduced a group, or failed. */
  hear(h: number, port: MessagePort, data: ToLeader) {
    const helper = this.helpers[h]
    if (helper.failed) return
    if (data.kind === 'ready') return this.handSource(port)
    if (data.kind === 'join') {
      helper.joined = true
      port.postMessage({ kind: 'levels', written: this.log } satisfies ToHelper)
      this.deal(helper, port)
    } else if (data.kind === 'reduced') {
      this.record(data.group, data.written)
      this.deal(helper, port)
    } else if (data.kind === 'failed') {
      helper.failed = true
      if (helper.group !== undefined) this.level.returned.push(helper.group)
      helper.group = undefined
    }
    if (this.settled()) this.log.length = 0
    this.wake?.()
  }
  /** Every level of `climb`: its groups dealt to the helpers joined, the rest reduced here, then
   *  taken here and by every helper joined. */
  async climbLevels(climb: ShareClimb<unknown>) {
    const { ports, helpers } = this
    for (let count = climb.plan(); count; count = climb.plan()) {
      this.level = { results: new Array(count), next: 0, returned: [], left: count }
      ports.forEach((port, h) => {
        if (this.active(h)) this.deal(helpers[h], port)
      })
      while (this.level.left > 0) {
        const group = this.claim()
        if (group === undefined) {
          await this.woken()
          continue
        }
        this.record(group, climb.reduce(group))
        await nextTurn()
      }
      const written = joined(this.level.results as Uint8Array[])
      climb.take(written)
      if (!this.settled()) this.log.push(written)
      ports.forEach((port, h) => {
        if (this.active(h)) port.postMessage({ kind: 'take', written } satisfies ToHelper)
      })
    }
  }
}

/**
 * Helps the shared cut led on `port`: the source asked for, its own climb begun over the copy the
 * leader hands, or over its own copy of the shared memory the leader handed first (`begin`), the
 * levels the leader already took taken again, then each group dealt reduced and each level taken,
 * until dismissed. Dismissed before any source came — a cut the
 * store kept, or one led to its end while this waited for a worker —, it begins nothing. A failure
 * tells the leader, which reduces the group itself.
 */
export async function helpSharedCut(
  begin: (source: ArrayBuffer) => ShareClimb<unknown> | Promise<ShareClimb<unknown>>,
  port: MessagePort,
): Promise<void> {
  const inbox: ToHelper[] = []
  let arrived: (() => void) | undefined
  port.onmessage = ({ data }: MessageEvent<ToHelper>) => {
    inbox.push(data)
    arrived?.()
  }
  const next = async () => {
    while (!inbox.length) await new Promise<void>((resolve) => (arrived = resolve))
    return inbox.shift()!
  }
  const tell = (message: ToLeader, transfer: Transferable[] = []) =>
    port.postMessage(message, transfer)
  let climb: ShareClimb<unknown> | undefined
  try {
    tell({ kind: 'ready' })
    const first = await next()
    if (first.kind === 'shared') {
      // Made while this waited for a worker: nothing to begin.
      if (Atomics.load(new Int32Array(first.source, 0, 1), 0)) return
      const own = new Uint8Array(first.source, FLAG_BYTES, first.bytes).slice().buffer
      climb = await begin(own)
    } else if (first.kind === 'source') climb = await begin(first.source)
    else return
    tell({ kind: 'join' })
    for (let message = await next(); message.kind !== 'done'; message = await next()) {
      if (message.kind === 'source' || message.kind === 'shared') continue
      if (message.kind === 'reduce') {
        const written = climb.reduce(message.group)
        tell({ kind: 'reduced', group: message.group, written }, [written.buffer])
        continue
      }
      // The level a `take` closes is the one planned last; the levels joined late are planned here.
      if (message.kind === 'take') climb.take(message.written)
      else
        for (const written of message.written) {
          climb.plan()
          climb.take(written)
        }
      climb.plan()
    }
  } catch {
    tell({ kind: 'failed' })
  } finally {
    climb?.drop()
    port.close()
  }
}
