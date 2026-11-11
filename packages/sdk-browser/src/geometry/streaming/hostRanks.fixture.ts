import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createHostRankDelta, type PackedList } from './hostRanks.ts'
import {
  createRankClosures,
  isRank,
  tableClosures,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { arenaInts, heapInts } from '../../wasm/arenaInts.ts'
import { countedList } from '../../gpu/core/selection.fixture.ts'
// The kernel's lists live in the module's arena: the module the tests ship is loaded first.
import '../../wasm/sdkWasm.fixture.ts'

/** What a frame keeps, read whole: what entered, what left, what is held, in their order. */
export type Listed = { entered: number[]; exited: number[]; held: number[] }

/** A frame's lists as packed pages — indices into the catalogue's records. */
export type PackedLists = { shown: readonly number[]; cut: readonly number[] }

/** `records`' bundles read from now on through a getter that counts each read: a moved frame closes
 *  a tabled rank over integers, and reads none (#1569). */
export function countBundleReads(records: readonly Ranked[]) {
  const reads = { count: 0 }
  for (const rec of records) {
    const dependencies = rec.dependencies
    Object.defineProperty(rec, 'dependencies', {
      get: () => (reads.count++, dependencies),
      configurable: true,
    })
  }
  return reads
}

const TYPED = ['Int32Array', 'Uint32Array', 'Uint8Array'] as const

/** The typed arrays `run` makes by name — `new Int32Array(…)` and its kin —, counted through the
 *  global constructors, wrapped for the time it runs. A list grown from one already held is made
 *  from that one's own kind (`resized`), and is not counted. */
export function typedArraysMade(run: () => void) {
  const global = globalThis as unknown as Record<(typeof TYPED)[number], Int32ArrayConstructor>
  const kept = TYPED.map((name) => global[name])
  let made = 0
  TYPED.forEach((name, at) => {
    global[name] = new Proxy(kept[at], {
      construct: (target, args) => (made++, Reflect.construct(target, args)),
    })
  })
  try {
    run()
  } finally {
    TYPED.forEach((name, at) => (global[name] = kept[at]))
  }
  return made
}

/** A difference's three lists, read whole. */
const listed = (d: {
  entered: ArrayLike<number>
  enteredCount: number
  exited: ArrayLike<number>
  exitedCount: number
  held: ArrayLike<number>
  heldCount: number
}): Listed => ({
  entered: countedList(d.entered, d.enteredCount),
  exited: countedList(d.exited, d.exitedCount),
  held: countedList(d.held, d.heldCount),
})

/**
 * THE ORACLE: the retained ranks' walk on records as #1569 left it in TypeScript — each list's
 * records marked through their rank, then each cut record's bundles closed, a tabled rank's from the
 * rank table (`./rankClosures.ts`, on the heap), another's from the record's own — and the
 * engine's difference over the marked ranks. The kernel must equal it bit for bit.
 */
function walkRanks(count: number, records: readonly Ranked[]) {
  const closures: RankClosures = createRankClosures(heapInts)
  let capacity = Math.max(0, count)
  tableClosures(closures, records, capacity)
  const marked = createMarkedList(),
    closed = createMarkedList(),
    difference = createCutDelta()
  const markRank = (rank: number | undefined) => {
    if (isRank(rank) && rank < capacity) marked.add(rank)
  }
  const markList = (list: readonly Ranked[]) => {
    for (let i = 0; i < list.length; i++) markRank(list[i].requestIndex)
  }
  const closeTabled = (rank: number) => {
    const starts = closures.starts.view,
      ranks = closures.ranks.view
    const from = starts[rank],
      to = starts[rank + 1]
    if (from === to || !closed.add(rank)) return
    for (let k = from; k < to; k++) markRank(ranks[k])
  }
  const closeRecord = (rec: Ranked, rank: number | undefined) => {
    const dependencies = rec.dependencies
    const inTable = isRank(rank) && rank < capacity
    if (!dependencies?.length || (inTable && !closed.add(rank))) return
    markList(dependencies)
  }
  return {
    grow(count: number, records: readonly Ranked[]) {
      capacity = Math.max(capacity, count)
      tableClosures(closures, records, capacity)
    },
    /** One frame over the lists of records, in the order the engine marks them. */
    frame(bootstrap: readonly Ranked[], shown: readonly Ranked[], cut: readonly Ranked[]) {
      marked.clear()
      closed.clear()
      markList(bootstrap)
      markList(shown)
      markList(cut)
      const tabled = closures.tabled.view
      for (const rec of cut) {
        const rank = rec.requestIndex
        if (isRank(rank) && rank < capacity && tabled[rank]) closeTabled(rank)
        else closeRecord(rec, rank)
      }
      difference.apply(marked.list, marked.count)
      return {
        entered: countedList(difference.entered, difference.enteredCount),
        exited: countedList(difference.exited, difference.exitedCount),
        held: countedList(difference.ids, difference.count),
      }
    },
  }
}

/** `pages` written into a list of the arena, as the engine holds its shown and cut lists. */
export function packedList<L extends PackedList>(list: L, pages: readonly number[]) {
  list.ints.fit(pages.length)
  list.ints.view.set(pages)
  list.count = pages.length
  return list
}

/** `pages` in a list of their own in the arena. */
export const arenaList = (pages: readonly number[]) =>
  packedList({ ints: arenaInts(), count: 0 }, pages)

/**
 * The kernel's delta over a catalogue whose packed pages are `records` themselves, the cover's
 * records `bootstrap`: a frame's lists are packed pages, written into lists of the arena.
 */
export function kernelRanks(
  count: number,
  records: Ranked[],
  bootstrap: readonly Ranked[],
  urls: readonly string[] = [],
) {
  const delta = createHostRankDelta(count, urls, records)
  delta.place(records, (packed) => records[packed], bootstrap)
  const shown = arenaList([]),
    cut = arenaList([])
  return {
    delta,
    /** The lists the frames are written into, in the arena. */
    shown,
    cut,
    frame: (lists: PackedLists) =>
      listed(delta.retain(packedList(shown, lists.shown), packedList(cut, lists.cut))),
    release() {
      delta.release()
      shown.ints.release()
      cut.ints.release()
    },
  }
}

/** The oracle and the kernel over the same catalogue: a frame of each, compared by the caller. */
export function bothRanks(count: number, records: Ranked[], bootstrap: readonly Ranked[]) {
  const oracle = walkRanks(count, records),
    kernel = kernelRanks(count, records, bootstrap)
  const of = (pages: readonly number[]) => pages.map((page) => records[page])
  return {
    oracle,
    kernel,
    bootstrap,
    frame: (lists: PackedLists) => ({
      oracle: oracle.frame(bootstrap, of(lists.shown), of(lists.cut)),
      kernel: kernel.frame(lists),
    }),
    /** The catalogue grows by `added`, as the engine grows it: the ranks first
     *  (`growCatalogue`), then the records join the packed pages behind the others
     *  (`adoptGrownCut`). */
    grow(count: number, added: readonly Ranked[]) {
      oracle.grow(count, added)
      kernel.delta.grow(count, added)
      for (const rec of added) records.push(rec)
      kernel.delta.layOut()
    },
  }
}

/** Emerald's recorded inputs (`tests/fixtures/streaming/emerald-retained-ranks.json.gz`, from the
 *  main-thread study of #1339): each record's rank — the records of a rank share its bundles, a few
 *  name none —, the cover's list, the shown list and two cuts, the second five pages longer. */
export function emeraldRanks() {
  const file = join(
    import.meta.dirname,
    '../../../../../tests/fixtures/streaming/emerald-retained-ranks.json.gz',
  )
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString()) as {
    capacity: number
    ranks: number[]
    hasBundles: number[]
    bundles: number[][]
    bootstrap: number[]
    shown: number[]
    cutA: number[]
    cutB: number[]
  }
  const undelta = (list: number[]) => {
    for (let i = 1; i < list.length; i++) list[i] += list[i - 1]
    return list
  }
  const bundleOf = (rank: number): Ranked => (rank < 0 ? {} : { requestIndex: rank })
  const bundles = data.bundles.map((ranks) => ranks.map(bundleOf))
  const records: Ranked[] = undelta(data.ranks).map((rank, row) => ({
    requestIndex: rank,
    dependencies: data.hasBundles[row] ? bundles[rank] : undefined,
  }))
  const bootstrap = undelta(data.bootstrap).map((row) => records[row])
  const shown = undelta(data.shown)
  return {
    capacity: data.capacity,
    records,
    bootstrap,
    a: { shown, cut: undelta(data.cutA) },
    b: { shown, cut: undelta(data.cutB) },
  }
}
