// The streaming queue's options, its limits and its state (`queue.ts`): what an update reads and
// writes from one frame to the next, by STREAMING PAGE (`pageUnits.ts`).
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import type { WebgpuDiagnosticChannel } from '../../diagnostic/events/frameEvents.ts'
import type { WebgpuPageTracking } from '../rows/page/pageTracking.ts'
import type { GroupClosure } from '../cut/groupClosure.ts'
import { copyRanks } from '../cut/adoption/copyRanks.ts'
import type { PageList } from '../selection/catalogue.ts'
import type { WebgpuResidencySets } from './sets.ts'
import {
  STREAMING_RULES,
  type StreamingOptions,
} from '../../../../sdk-core/src/contracts/streamingOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createHeap } from '../../../../math/src/sequence/heap.ts'
import { createFrameGate } from '../integration/frameBudget.ts'
import { createPageRequests } from './pageRequests.ts'
import { createUnitParents } from './queueHold.ts'
import { createPoolPressure } from './poolPressure.ts'
import type { ReachOptions } from './requestReach.ts'
import { holdRanks } from '../../placement/ranks/rankMap.ts'

export type QueueOptions = {
  tracking: WebgpuPageTracking
  sets: WebgpuResidencySets
  /** The groups a request's cut rule needs, up to the roots: a counted closure of the requests'
   *  own, never the publication's (`./requestedUnits.ts`). */
  closure: Pick<GroupClosure, 'apply' | 'delta' | 'hostBytes' | 'closeOver' | 'renumber'>
  /** The layout whose compactions the requests and the readbacks read follow (`./pageRequests.ts`,
   *  `forgetReadbacks`), the session's. */
  owner?: object
  /** The placements and their structures, the requests reached through them (`./requestReach.ts`). */
  roots: ReachOptions['roots']
  placement: ReachOptions['placement']
  /** A record's first packed rank, -1 for one no placement holds. */
  rankOf: (rec: PageRec) => number
  /** The packed catalogue the readbacks' ids resolve in. */
  packedPages: PageList
  /** The streaming's settings (`streamingOptions.ts`): the session's context, which
   *  `setStreaming` writes; each update reads them again (`limitsOf`). */
  settings: StreamingOptions
  /** The streaming pool's slots — a streaming page each — past the root cover. */
  streamingSlots: () => number
  getCache: () => GpuPageCache | undefined
  getFrame: () => number
  /** Whether the session's image clock is the world's (`EngineContext.worldImageClock`): the
   *  installs are then paced on no wall clock (`createFrameGate`). */
  standing?: boolean
  isLost: () => boolean
  /** The root cover's pins, followed before each update (`pinUpdater.ts`). */
  updatePins: () => void
  /** The pages a page depends on (`../selection/pageParents.ts`). */
  parentsOf: (page: PageRec) => readonly PageRec[]
  /** Whether the bytes the pool uploads for a page served from memory are at hand. */
  hasBytes: (page: PageRec) => boolean
  /** Starts the read of the bytes the pool uploads for `page`, which its load joins; none for a
   *  page served from memory (`hasBytes`). */
  read: (page: PageRec, signal: AbortSignal | undefined) => Promise<unknown> | undefined
  /** Whether the object `page` belongs to is invalid: a read of it was given up for good
   *  (`../streaming/pageStreamer.ts`, `failed`). A page of it still on its way is dropped once it
   *  arrives, never installed (`./queueInstalls.ts`). */
  invalid: (page: PageRec) => boolean
  /** The rank of a page a later holder brought into the root cover: the lowest loaded first. */
  coverRank: (page: PageRec) => number
  /** The pages of a streaming page given up for good, or taken back (`refused`): who reads the
   *  refusal is told (`../clusters/clusterResidency.ts`). */
  refusalMoved?: (pages: readonly PageRec[]) => void
  signal?: AbortSignal
  markLost: (error: unknown) => void
  traceEnabled: boolean
  traceDiagnostic: WebgpuDiagnosticChannel['traceDiagnostic']
  diagnosticFailure: WebgpuDiagnosticChannel['diagnosticFailure']
}

/** A streaming page a victim walk gave up (`queueStarts.ts`, `victims`): its number, the address
 *  of one of its pages the pool still holds — the slot the arrival takes —, and its record. */
export type Victim = { unit: number; address: string; page: PageRec }

/**
 * A streaming page started: its number, its pages' records, the streaming page whose slot
 * it takes (`victim`, none for a free slot or the slot its pages already hold), whether it took a
 * free slot (`onFree`) or a free root grain (`onGrain`), whether it is a root-cover page — pinned
 * on arrival, outside the pending
 * bound —, the pool it was started on, its pages' reads — settled once their bytes are in
 * (`ready`) or one failed for good (`failed`, `error`) —, none for pages served from memory.
 */
export type Started = {
  unit: number
  pages: readonly PageRec[]
  victim: Victim | undefined
  onFree: boolean
  onGrain: boolean
  cover: boolean
  /** Whether it is a root page, which takes a root grain (`onGrain`, or one the pool holds
   *  already): installed whole, never slowed by the simulated bandwidth. */
  root: boolean
  cache: GpuPageCache
  read: Promise<void> | undefined
  ready: boolean
  failed: boolean
  error: unknown
  /** The bytes of its pages the simulated bandwidth has not let it take yet
   *  (`streamingBandwidthLimit`, `./queueInstalls.ts`): none counted until it is asked. */
  bytesLeft?: number
}

/** The pacing of the installs, per frame of the engine (`createFrameGate`): `installFrame` the one
 *  the installs left were counted for, `installsLeft` how many it has; `bandwidthFrame` the one the
 *  simulated bandwidth was paced for (`paceFrame`), `bandwidthAt` the clock it was paced at, ms —
 *  none before the first frame —, `share` the bytes it gives each page of the frame. */
const createInstallPacing = () => ({
  installFrame: -1,
  installsLeft: 0,
  bandwidthFrame: -1,
  bandwidthAt: undefined as number | undefined,
  share: 0,
})

/** The limits an update runs by, in streaming pages: each setting read by its one resolver, the
 *  installs never more than may be pending, the high mark of the pool's load never under its low
 *  mark, the simulated bandwidth in megabytes a second (negative: none). Written into `into` when
 *  one is given, so an update allocates none. */
export function limitsOf(settings: StreamingOptions, into: Limits = {} as Limits): Limits {
  const read = <F extends keyof typeof STREAMING_RULES>(field: F) =>
    readSetting(STREAMING_RULES, settings, field)
  const maxPendingPages = read('streamingMaxPendingPages'),
    minPoolPercent = read('streamingQualityMinPoolPercent')
  into.maxPendingPages = maxPendingPages
  into.maxInstallsPerFrame = Math.min(read('streamingMaxInstallsPerFrame'), maxPendingPages)
  into.minPoolPercent = minPoolPercent
  into.maxPoolPercent = Math.max(minPoolPercent, read('streamingQualityMaxPoolPercent'))
  into.minScale = read('streamingQualityMinScale')
  into.bandwidthLimit = read('streamingBandwidthLimit')
  return into
}

/** The limits an update runs by (`limitsOf`). */
type Limits = {
  maxPendingPages: number
  maxInstallsPerFrame: number
  minPoolPercent: number
  maxPoolPercent: number
  minScale: number
  bandwidthLimit: number
}

export type QueueState = ReturnType<typeof createQueueState>

/** The views' readbacks an update reads: each view's last adopted, a drawn capture's apart — its
 *  requests first (#268) — (`../cut/adoption/publication.ts`, `viewReadbacks`). */
export type ViewReadbacks = {
  readonly cuts: readonly GpuCut[]
  readonly first: GpuCut | null
}

/** The readbacks to read the requests of — the capture's first —, when one of them is new: written
 *  into the lists the state holds (`copyRanks`), so no update makes one (`./queue.ts`). */
export function freshCuts(
  s: Pick<QueueState, 'readFirst' | 'readCuts' | 'readAll'>,
  { cuts, first }: ViewReadbacks,
) {
  const { readCuts, readAll } = s
  let held = first === s.readFirst && cuts.length === readCuts.length
  for (let at = 0; held && at < cuts.length; at++) held = cuts[at] === readCuts[at]
  if (held) return undefined
  s.readFirst = first
  copyRanks(readCuts, cuts)
  if (!first) return readCuts
  readAll[0] = first
  copyRanks(readAll, cuts, cuts.length, 1)
  return readAll
}

/** The readbacks the last requests were read from let go (`freshCuts`): another pool's, or taken
 *  before a compaction of the session's ranks, which name the ranks before
 *  (`../../placement/ranks/rankMap.ts`) — the views let theirs go with them, and the requests,
 *  renumbered, stand until a readback the views adopt next is read. */
export function forgetReadbacks(s: Pick<QueueState, 'readFirst' | 'readCuts' | 'readAll'>) {
  s.readFirst = null
  s.readCuts.length = s.readAll.length = 0
}

/** What the update plans from: the requests, the limits, the pressure and the readbacks read. */
function planningState(o: QueueOptions, parents: ReturnType<typeof createUnitParents>) {
  const { tracking, sets } = o
  return {
    /** The streaming pages each streaming page depends on (`createUnitParents`). */
    parents,
    /** The pool the streaming holds pages of: another one lets them all go (`reset`). */
    cache: undefined as GpuPageCache | undefined,
    /** The readbacks the last requests were read from: an update reads them again only once one
     *  of them is another. Held lists, written in place: the capture's then the views', and those
     *  with the capture's first (`freshCuts`). */
    readFirst: null as GpuCut | null,
    readCuts: [] as GpuCut[],
    readAll: [] as GpuCut[],
    requests: createPageRequests({
      packedPages: o.packedPages,
      keyOf: tracking.keyOf,
      units: tracking.units,
      parents,
      covers: sets.covers,
      coverHolders: sets.coverHolders,
      followCover: sets.followCover,
      keyCount: () => tracking.keyCount,
      closure: o.closure,
      roots: o.roots,
      placement: o.placement,
      rankOf: o.rankOf,
      owner: o.owner,
    }),
    /** The limits the last update read (`limitsOf`). */
    limits: limitsOf(o.settings),
    pressure: createPoolPressure(),
    /** The engine's frames, which pace the installs (`createFrameGate`). */
    gate: createFrameGate(o.standing),
  }
}

/** What the installs run on: the pending pages, the loads under way and the places chosen. */
function installState() {
  const priority = { ranks: new Float64Array(64) }
  return {
    /** Streaming pages started whose install is not handed to the pool yet, in the order
     *  started. */
    pending: [] as Started[],
    /** Loads handed to the pool and not settled: they never reject. */
    loads: new Set<Promise<void>>(),
    /** The streaming pages landed so far (`arrivals`, `./queue.ts`). */
    arrivals: 0,
    /** Started streaming pages that take a free slot, until their load settles. */
    onFree: 0,
    /** Started root pages that take a free root grain, until their load settles. */
    onGrain: 0,
    /** The root pages the last update found no root grain for: the root region grows for them
     *  (`../../frame/io/memory.ts`, `growWebgpuRootRegion`). */
    rootsShort: 0,
    /** Root-cover streaming pages whose load runs. */
    covering: new Set<number>(),
    /** Streaming pages whose bytes failed for good: never started again by this session. */
    refused: new Set<number>(),
    /** What a frame's installs and its simulated bandwidth leave (`createInstallPacing`). */
    pacing: createInstallPacing(),
    /** The last update left streaming pages it would have started but for the pending bound. */
    more: false,
    /** The install loop and whether it runs (`pump`). */
    pump: undefined as Promise<void> | undefined,
    pumping: false,
    /** The failure that withdrew the device: the loop ends on it. */
    lost: undefined as unknown,
    /** Each requested streaming page's priority, by its place in the requests (`highest`). */
    priority,
    /** The heap of `highest`, empty between updates: the lowest priority first, the later place
     *  of a tie first. */
    top: createHeap<number>(
      (a, b) =>
        priority.ranks[a] < priority.ranks[b] || (priority.ranks[a] === priority.ranks[b] && a > b),
    ),
    /** The places `highest` chose, rewritten by each call. */
    chosen: [] as number[],
    /** Streaming pages the last update started, for its trace. */
    started: 0,
  }
}

export function createQueueState(o: QueueOptions) {
  const parents = createUnitParents(o.parentsOf, o.tracking)
  const s = { o, ...planningState(o, parents), ...installState() }
  const { streamed } = o.sets
  if (o.owner) holdRanks(o.owner, 'readbacks', () => forgetReadbacks(s))
  return Object.assign(s, {
    /** Whether a requested streaming page is neither started nor resident, nor refused: one the
     *  starts rank (`./queueStarts.ts`). */
    missing: (unit: number) => !streamed.has(unit) && !s.refused.has(unit),
  })
}
