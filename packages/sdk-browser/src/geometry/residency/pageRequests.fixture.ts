/**
 * A generated world for the request table's proofs, its readbacks frame after frame, and the table
 * it is proven against.
 *
 * Two primitives of synthetic DAGs (`../cut/cutRule.fixture.ts`), placed five times between them,
 * the placements of one sharing its records; their pages filed in streaming pages of five ranks
 * running, so a streaming page straddles two levels, and some leaves among coarse pages, so the
 * streaming pages' parents loop; a page
 * with no bytes; the first primitive's coarsest level the root cover. The views' readbacks come as
 * the engine lands them, a new object each: requests that come and go and wander in order,
 * priorities that drift — the GPU's zero and its largest among them —, a head alone now and then
 * (`truncated`), a shadow descent's and the imprints' beside the view's, a capture's ahead of them,
 * prefetches, and frames that repeat the last words.
 *
 * `referenceRequests` is the request table as it was before it was kept: rebuilt from the whole cut
 * each update, its priorities in a hash map, written anew from its rule (`./pageRequests.ts`).
 */
import type { PageRec, ClusterRoot } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { ruleDag } from '../cut/cutRule.fixture.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createPageParents } from '../selection/pageParents.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { hasPage } from '../rows/page/pageSlots.ts'
import { REQUEST_PRIORITY_MAX } from '../dag/request/request.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { createUnitParents } from './queueHold.ts'
import { createCoverKeys } from './coverKeys.ts'

/** The placements, by primitive: the first placed three times, the second twice, interleaved. */
const PLACED = [0, 1, 0, 0, 1]

/** The streaming page of primitive `k`'s page at `rank` of `level`: five ranks running. The
 *  coarsest level's apart — pages no group replaces —: the first primitive's, the cover, with the
 *  second's first, so the lifts skip that streaming page and its page is reached through the group
 *  that output it alone; the second's others each alone, so one request names two streaming pages.
 *  Every seventh leaf among coarse pages, so a streaming page depends on one that depends on it: the
 *  lifts' loop, where their order decides a priority. */
function unitOf(k: number, level: number, rank: number, top: number) {
  if (level === top) return k === 0 || rank === 0 ? 'top' : `s${k}/top${rank}`
  return `s${k}/${level === 0 && rank % 7 === 0 ? 1 : Math.floor(rank / 5)}`
}

export function requestWorld() {
  const dags = [ruleDag(64), ruleDag(40)]
  const top = dags.map((dag) => maxOf(dag.pages.map((page) => page.level)))
  const records = dags.map((dag, k) =>
    dag.pages.map(
      (page, rank) =>
        ({
          ...page,
          // The second primitive's last leaf wears no surface: a record with no page.
          url: k === 1 && rank === dag.pages.length - 1 ? '' : `p${k}/${page.url}`,
          streamUrl: unitOf(k, page.level, rank, top[k]),
        }) as unknown as PageRec,
    ),
  )
  const roots = PLACED.map((k) => ({
    world: dags[k].world,
    structure: dags[k].structure,
    pages: records[k],
  })) as unknown as ClusterRoot<PageRec>[]
  const baseOfRoot = new Int32Array(PLACED.length)
  let packedCount = 0
  PLACED.forEach((k, r) => {
    baseOfRoot[r] = packedCount
    packedCount += records[k].length
  })
  const placement = { baseOfRoot, packedCount }
  const packed = roots.flatMap((root) => root.pages)
  const tracking = createWebgpuPageTracking(records.flat())
  const firstRank = new Map<PageRec, number>()
  packed.forEach((rec, id) => void (firstRank.has(rec) || firstRank.set(rec, id)))
  const rankOf = (rec: PageRec) => firstRank.get(rec) ?? -1
  const parentsOf = createPageParents(roots, placement, rankOf)
  // The root cover by holders, as the residency sets keep it: the first primitive's coarsest level,
  // its holders read through their owner at each use as every reader of the cover's keys does.
  const coverHolders = createCoverKeys(tracking.keyCount)
  for (const rec of records[0])
    if (rec.level === top[0]) coverHolders.holders[tracking.keyOf(rec)] = 1
  const followers: ((key: number, on: boolean) => void)[] = []
  /** Page `rec` joins the cover (`on`) or leaves it, its followers told as the sets tell them. */
  const holdCover = (rec: PageRec, on: boolean) => {
    const key = tracking.keyOf(rec)
    if (coverHolders.holders[key] === (on ? 1 : 0)) return
    coverHolders.holders[key] = on ? 1 : 0
    for (const follow of followers) follow(key, on)
  }
  /** What a request table is made of (`createPageRequests`), each its own closure. */
  const options = () => ({
    packedPages: packed,
    keyOf: tracking.keyOf,
    units: tracking.units,
    parents: createUnitParents(parentsOf, tracking),
    covers: (key: number) => coverHolders.holders[key] > 0,
    coverHolders,
    filed: () => tracking.filed,
    followCover: (follow: (key: number, on: boolean) => void) => void followers.push(follow),
    closure: createGroupClosure(roots, placement, packed),
    roots,
    placement,
    rankOf,
  })
  return { roots, placement, packed, tracking, coverHolders, holdCover, options }
}

export type RequestWorld = ReturnType<typeof requestWorld>
type RequestOptions = ReturnType<RequestWorld['options']>

/** One request: a page, the pages it names from there, its priority. */
type Ask = { page: number; count: number; priority: number }

/** A priority as the GPU gives one: mostly ordinary, now and then 0 or the largest it gives. */
function priorityOf(random: Random) {
  const roll = random()
  if (roll < 0.03) return 0
  if (roll < 0.06) return REQUEST_PRIORITY_MAX
  return 1 + Math.floor(random() * 4096)
}

/** A request of `world`'s: a packed page and the pages of its group behind it — or of none, as
 *  roots — three at most. */
function askOf(world: RequestWorld, random: Random): Ask {
  const page = Math.floor(random() * world.placement.packedCount),
    group = world.packed[page].group
  let count = 1
  while (count < 3 && world.packed[page + count]?.group === group) count++
  return { page, count: 1 + Math.floor(random() * count), priority: priorityOf(random) }
}

/** A view's requests one frame on: some gone, some new, priorities drifting, the order wandering. */
function stepAsks(world: RequestWorld, random: Random, asks: Ask[], size: number) {
  const kept = asks.filter(() => random() > 0.15)
  while (kept.length < size) kept.push(askOf(world, random))
  for (const ask of kept) if (random() < 0.3) ask.priority = priorityOf(random)
  for (let i = kept.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[kept[i], kept[j]] = [kept[j], kept[i]]
  }
  return kept
}

/** The readback of `asks`, a new object as each landing is: a view's names its pages, increasing
 *  (`pageIds`); a descent's names none (`requestsOnly`). Its lists are read by their counts, as a
 *  reader's are: past them lies what an earlier read left, here the requests asked a page lower —
 *  or higher, from the first —, a thousand higher, and the pages they name. */
function readbackOf(asks: readonly Ask[], view: boolean, truncated = false): GpuCut {
  const named = (list: readonly Ask[]) =>
    list.flatMap(({ page, count }) => Array.from({ length: count }, (_, k) => page + k))
  const pageIds = view ? named(asks) : []
  const moved = asks.map((ask) => ({ ...ask, page: ask.page > 0 ? ask.page - 1 : ask.page + 1 }))
  const stale = asks.concat(moved)
  return {
    result: {
      requests: {
        pages: stale.map((ask) => ask.page),
        counts: stale.map((ask) => ask.count),
        priorities: stale.map((ask, at) => ask.priority + (at < asks.length ? 0 : 1000)),
        count: asks.length,
      },
      pageIds: pageIds.sort((a, b) => a - b).concat(view ? named(moved) : []),
      pageCount: pageIds.length,
      truncated,
    },
  } as unknown as GpuCut
}

/** A prefetch a frame asks: packed pages, the updates it asks them for, its priority if any. */
export type PrefetchAsk = { pages: number[]; updates: number; priority?: number }

/** One frame's readbacks — the capture's first when one is drawn — and the prefetch it asks. */
export type RequestFrame = { cuts: GpuCut[]; prefetch?: PrefetchAsk; repeated: boolean }

/** `frames` frames of `world`'s views from `seed`: the main view's, a shadow descent's and the
 *  imprints' requests, a capture's now and then. Every fifth frame repeats the last one's words. */
export function requestFrames(world: RequestWorld, frames: number, seed = 7): RequestFrame[] {
  const random = mulberry32(seed)
  let main: Ask[] = [],
    shadow: Ask[] = [],
    imprints: Ask[] = [],
    capture: Ask[] = []
  const out: RequestFrame[] = []
  for (let f = 0; f < frames; f++) {
    const repeated = f % 5 === 4
    if (!repeated) {
      main = stepAsks(world, random, main, 60)
      shadow = stepAsks(world, random, shadow, 30)
      imprints = f % 3 ? stepAsks(world, random, imprints, 10) : []
      capture = f % 7 === 3 ? stepAsks(world, random, capture, 12) : []
    }
    const truncated = !repeated && f % 11 === 6
    const cuts = [
      ...(capture.length ? [readbackOf(capture, true)] : []),
      readbackOf(truncated ? main.slice(0, main.length >> 1) : main, true, truncated),
      readbackOf(shadow, false),
      ...(imprints.length ? [readbackOf(imprints, false)] : []),
    ]
    const prefetch =
      !repeated && f % 9 === 2
        ? {
            pages: [0, 1, 2].map(() => Math.floor(random() * world.placement.packedCount)),
            updates: 1 + Math.floor(random() * 4),
            priority: random() < 0.5 ? undefined : 1 + Math.floor(random() * 8192),
          }
        : undefined
    out.push({ cuts, prefetch, repeated })
  }
  return out
}

/** The request table rebuilt from the whole cut each update, a hash map of priorities: the rule of
 *  `./pageRequests.ts`, written anew — the one the kept tables are proven against. */
export function referenceRequests(
  o: Pick<RequestOptions, 'packedPages' | 'keyOf' | 'units' | 'parents' | 'covers' | 'closure'>,
) {
  const priority = new Map<number, number>(),
    lifting = new Set<number>(),
    keys: number[] = [],
    firsts: PageRec[] = []
  let prefetches: (PrefetchAsk & { left: number; asked: number })[] = []
  const join = (unit: number, rec: PageRec) => void (keys.push(unit), firsts.push(rec))
  const note = (rec: PageRec, asked: number) => {
    if (!hasPage(rec) || o.covers(o.keyOf(rec))) return
    const unit = o.units.of(o.keyOf(rec)),
      held = priority.get(unit) ?? 0
    if (!held) join(unit, rec)
    priority.set(unit, Math.max(held, asked))
  }
  const visit = (_id: number, rec: PageRec, asked: number) => note(rec, asked)
  const lift = (unit: number, asked: number) => {
    if (asked + 1 > 0xffffffff) return
    lifting.add(unit)
    for (const parent of o.parents(unit)) {
      const held = priority.get(parent) ?? 0
      if (asked + 1 <= held || lifting.has(parent) || o.covers(o.units.keys(parent)[0])) continue
      const rec = held ? undefined : o.units.records(parent).find(hasPage)
      if (!held && !rec) continue
      if (rec) join(parent, rec)
      priority.set(parent, asked + 1)
      lift(parent, asked + 1)
    }
    lifting.delete(unit)
  }
  const recordOf = (id: number) => o.packedPages[id]
  return {
    take(cuts: readonly GpuCut[]) {
      priority.clear()
      keys.length = firsts.length = 0
      for (const { result } of cuts)
        for (let i = 0; i < result.requests.count; i++) {
          const first = result.requests.pages[i],
            named = Math.max(1, result.requests.counts[i] | 0)
          for (let k = 0; k < named; k++) {
            const rec = recordOf(first + k)
            if (rec) note(rec, Math.max(1, result.requests.priorities[i] >>> 0))
          }
        }
      for (const ask of prefetches) {
        ask.asked = ask.priority ?? REQUEST_PRIORITY_MAX - ask.left
        ask.left--
        for (const id of ask.pages) if (recordOf(id)) note(recordOf(id)!, ask.asked)
      }
      for (const { result } of cuts)
        o.closure.closeOver(
          result.requests.pages,
          visit,
          result.requests.priorities,
          result.requests.count,
        )
      for (const ask of prefetches)
        o.closure.closeOver(
          ask.pages,
          visit,
          ask.pages.map(() => ask.asked),
        )
      for (const unit of keys.slice()) lift(unit, priority.get(unit)!)
      prefetches = prefetches.filter((ask) => ask.left > 0)
    },
    prefetch({ pages, updates, priority: given }: PrefetchAsk) {
      const left = clamp(updates, 1, 30)
      const priority =
        given === undefined ? undefined : clamp(Math.floor(given), 1, REQUEST_PRIORITY_MAX)
      prefetches.push({ pages, updates, priority, left, asked: 0 })
    },
    keys,
    recordAt: (at: number) => firsts[at],
    get count() {
      return keys.length
    },
    priorityOf: (unit: number) => priority.get(unit) ?? 0,
  }
}

/** The streaming pages a table requests, in increasing order. */
export const requestedOf = (table: { keys: ArrayLike<number>; count: number }) =>
  Array.from({ length: table.count }, (_, at) => table.keys[at]).sort((a, b) => a - b)
