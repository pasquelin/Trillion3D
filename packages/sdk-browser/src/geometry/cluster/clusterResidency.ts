import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { PageRec } from '../selection/types.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { awaitsPageBytes } from '../rows/page/pageSlots.ts'
import { rowHasGeometry } from '../rows/page/pageRow.ts'
import { castsIntoMaps, drawsIntoImprints } from '../../materials/surface/transparentShadow.ts'
import {
  infoOfPacked,
  rootOfPacked,
  UNSEATED,
  type PlacementIndex,
} from '../selection/placements.ts'
import type { CutSeats } from '../dag/runtime/runtimeSeats.ts'
import { createSparseInts } from '../cut/sparseInts.ts'
import { noteClass, type PresentClasses } from '../../gpu/core/presentClasses.ts'
import {
  CLUSTER_INFO,
  CLUSTER_INFO_BYTES,
  CLUSTER_INFO_WORDS,
} from '../dag/info/clusterInfoLayout.ts'
import { FLAG_DISPLACED, FLAG_MASK } from '../../visibility/types.ts'
import { ARRIVAL_HELD_SECONDS, arrivalWord } from '../../visibility/arrival.ts'
import { UNTESSELLATED } from '../../visibility/tessellation/rowWgsl.ts'
import type { ClusterState } from './clusterState.ts'
import type { createInfoWriter } from './infoWrite.ts'
import { createInfoStage } from './infoStage.ts'
import { MAPS, VIEWS, createShownPrimitives, type ShownRoot } from './shownPrimitives.ts'

/** Where the cluster records go and which cluster each page's record is: the cut's buffers and
 *  tables, none before the cut exists (`GpuSelection.cutTables`, `GpuSelection.info`). */
export type InfoTarget = {
  device: GPUDevice
  /** The records' buffer (`../dag/info/clusterInfoLayout.ts`): another once the cut is made again, or
   *  its slots grow (`../dag/slotGrowth.ts`). */
  buffer: GPUBuffer
  /** What a packed page's index adds to reach its record, and the packing's placements. */
  infoShift: Uint32Array
  placement: PlacementIndex
  /** The HLOD actors in the cut's slots (`GpuSelection.seats`): a page of one that has none, or
   *  leaves it, is resident nowhere, and has no record. */
  seats?: Pick<CutSeats, 'seated' | 'moved' | 'takeMoved'>
  /** The records of the clusters never measured, told to the GPU's measure (`../dag/info/measureWgsl.ts`)
   *  once written. */
  measure(records: Uint32Array, count: number): void
  /** Told the records written, `count` from `first` on, as wider ones may be made beside them
   *  (`GpuSelection.infoWritten`). */
  wrote?(first: number, count: number): void
}

/** What the pass keeps per cluster record that is written: a page that names it (plus one), the
 *  slot it was written at (plus one), the epoch of the surfaces it was written at, its class
 *  (plus one) in the image's classes and in the imprints', the clocks its raster outputs read while
 *  the maps draw it (`clocksOf`), and its class and clocks again where they are counted while a
 *  placement shows it (`drawnClassOf`, `casterClocksOf`). A record never written reads zero in each. */
interface Records {
  clusters: ClusterState
  recordOf: (page: number) => PageRec | undefined
  write: ReturnType<typeof createInfoWriter>
  roots: readonly ShownRoot[]
  classes: PresentClasses
  drawnClasses: PresentClasses
  imprintClasses: PresentClasses
  displacedClasses: PresentClasses
  casterClocks: PresentClasses
  onResidenceChange: (rec: PageRec, page: number) => void
  refused?: (rec: PageRec) => boolean
  onRefused?: (page: number) => void
  pageOf: ReturnType<typeof createSparseInts>
  slotOf: ReturnType<typeof createSparseInts>
  epochOf: ReturnType<typeof createSparseInts>
  classOf: ReturnType<typeof createSparseInts>
  drawnClassOf: ReturnType<typeof createSparseInts>
  imprintClassOf: ReturnType<typeof createSparseInts>
  displacedOf: ReturnType<typeof createSparseInts>
  clocksOf: ReturnType<typeof createSparseInts>
  casterClocksOf: ReturnType<typeof createSparseInts>
  shown: ReturnType<typeof createShownPrimitives>
  /** Where the sync under way writes: what a page's primitive is read through (`baseOf`). */
  at: InfoTarget | undefined
  baseOf: (rank: number) => number
  crossed: (base: number, length: number) => void
  bufferHeld: GPUBuffer | undefined
  /** The shifts of the packing the records are written for: another cut's are its own. */
  shiftHeld: Uint32Array | undefined
  epochHeld: number
  stage: ReturnType<typeof createInfoStage> | undefined
  follower: { sync(): void; dirty: boolean }
  cacheReady: () => boolean
  target: () => InfoTarget | undefined
  /** Whether a page record entering residency is stamped as it arrives (`../../visibility/arrival.ts`),
   *  and the image's own clock, seconds, it is stamped at. */
  arrives?: (rec: PageRec) => boolean
  clock?: () => number
  /** The records stamped, by their rank: the page stamped (plus one) and the time, cleared once
   *  `ARRIVAL_HELD_SECONDS` are gone (`expireArrivals`). */
  stamped: Map<number, { page: number; at: number }>
  /** The primitives whose root arrived stamped, by their first record: when, forgotten with the
   *  stamp. A finer page that arrives meanwhile is stamped at that time (`arrivalOf`). */
  arrived: Map<number, number>
}

/** The cluster record of packed page `page`, its share's (`infoOfPacked`): -1 for a page no
 *  placement holds. */
const infoOf = (target: InfoTarget, page: number) =>
  infoOfPacked(target.placement, target.infoShift, page)

/** Record `n` wears the class `key` in the tally `classes` it is told in by `of`, or none (-1). */
const noteWorn = (classes: PresentClasses, of: Records['classOf'], n: number, key: number) => {
  const before = of.get(n) - 1
  if (before === key) return
  if (before >= 0) noteClass(classes, before, -1)
  if (key >= 0) noteClass(classes, key, 1)
  of.set(n, key + 1)
}

/** The first record of the primitive root `rank` places, under `target`: what every placement of
 *  it shares (`infoShift`). */
const baseOf = (target: InfoTarget, rank: number) =>
  (target.placement.baseOfRoot[rank] + target.infoShift[rank]) >>> 0

/** What the placements of packed page `page`'s primitive show (`VIEWS`, `MAPS`); both for a page
 *  no root holds. */
function shownAt(r: Records, target: InfoTarget, page: number) {
  const rank = rootOfPacked(target.placement, page)
  return rank < 0 ? VIEWS | MAPS : r.shown.shows(baseOf(target, rank))
}

/** Record `n` counted as its placements show it, `shows`: its class among the classes drawn while
 *  a view draws it, the clocks its raster outputs read among the casters' while the maps do. */
function countShown(r: Records, n: number, shows: number) {
  noteWorn(r.drawnClasses, r.drawnClassOf, n, shows & VIEWS ? r.classOf.get(n) - 1 : -1)
  const clocks = r.clocksOf.get(n)
  noteWorn(r.casterClocks, r.casterClocksOf, n, shows & MAPS && clocks ? clocks : -1)
}

/** The records of the primitive whose first record is `base`, `length` of them, counted again:
 *  what its placements show changed. */
function crossedAt(r: Records, base: number, length: number) {
  const shows = r.shown.shows(base)
  for (let i = 0; i < length; i++) {
    const n = (base + i) >>> 0
    if (r.slotOf.get(n) !== 0) countShown(r, n, shows)
  }
}

/** Every record written counted again: the placements were counted anew. */
function countAllShown(r: Records, target: InfoTarget) {
  r.pageOf.forEach((n, page) => countShown(r, n, shownAt(r, target, page - 1)))
}

/** Whether page record `rec` draws from a cluster record of its own: one the shadow maps draw
 *  (`castsIntoMaps`) — an opaque one, and a frosted blended one —, or the imprints (`PageRec.carded`); another blended one draws from its
 *  slot itself (`../../blend/transparent/spans.ts`). */
const drawsFromRecord = (rec: PageRec) =>
  (castsIntoMaps(rec) || drawsIntoImprints(rec)) && rowHasGeometry(rec)

/** Cluster record `n` made current for page `page` in its slot `offset`: written when it is
 *  absent, at another slot or at another epoch of the surfaces. Only an opaque one is shaded from the
 *  visibility buffer: its class and surface alone are counted there; the imprints' classes count those a capture shades (`drawsIntoImprints`). */
const ensure = (
  r: Records,
  n: number,
  page: number,
  rec: PageRec,
  offset: number,
  arrival?: number,
) => {
  const { clusters } = r
  const held = r.slotOf.get(n) - 1
  const rewritten = clusters.rewritten.has(rec)
  if (held === offset && r.epochOf.get(n) === clusters.infoEpoch && !rewritten) return
  const written = r.write(rec, offset)
  // A row moved in its slot, or written at another epoch, while its dither runs keeps its stamp,
  // at its first time: written without it, it would show whole at once.
  const kept = r.stamped.get(n)
  r.stamped.delete(n)
  if (arrival !== undefined) stamp(r, n, page, written.words, arrival)
  else if (kept) stamp(r, n, page, written.words, kept.at)
  r.stage!.put(n, written.words)
  if (drawsIntoImprints(rec)) noteWorn(r.imprintClasses, r.imprintClassOf, n, written.classKey)
  // The clocks its shadow moves with, while the maps draw it: none for a record the imprints alone draw.
  r.clocksOf.set(n, castsIntoMaps(rec) ? written.clocks : 0)
  if (!rec.transparent) {
    noteWorn(r.classes, r.classOf, n, written.classKey)
    const flags = written.words[CLUSTER_INFO.at.flags]
    noteWorn(
      r.displacedClasses,
      r.displacedOf,
      n,
      flags & FLAG_DISPLACED && !(flags & UNTESSELLATED) ? written.classKey : -1,
    )
    clusters.surfaces.set(n, rec.material)
  }
  countShown(r, n, shownAt(r, r.at!, page))
  if (held < 0) r.stage!.measure(n)
  r.pageOf.set(n, page + 1)
  r.slotOf.set(n, offset + 1)
  r.epochOf.set(n, clusters.infoEpoch)
}

/** Record `n`, made for page `page` in `words`, stamped as it arrived at `at` on the image's clock:
 *  an opaque one kept whole past its dither, a cutout one cut by its mask after it (`arrivalWord`). */
const stamp = (r: Records, n: number, page: number, words: Uint32Array, at: number) => {
  words[CLUSTER_INFO.at.arrival] = arrivalWord(at, (words[CLUSTER_INFO.at.flags] & FLAG_MASK) !== 0)
  r.stamped.set(n, { page: page + 1, at })
}

/** One word of zero, what a stamp is cleared with. */
const NO_ARRIVAL = new Uint32Array(1)

/** The stamps whose dither ran its time cleared in `target`'s buffer, word by word, while the record
 *  still holds the page stamped; the record let go or written again keeps none already. */
const expireArrivals = (r: Records, target: InfoTarget) => {
  if (!r.stamped.size && !r.arrived.size) return
  const now = r.clock?.() ?? Infinity
  for (const [base, at] of r.arrived) if (now - at >= ARRIVAL_HELD_SECONDS) r.arrived.delete(base)
  for (const [n, { page, at }] of r.stamped) {
    if (now - at < ARRIVAL_HELD_SECONDS) continue
    r.stamped.delete(n)
    if (r.pageOf.get(n) !== page) continue
    target.device.queue.writeBuffer(
      target.buffer,
      n * CLUSTER_INFO_BYTES + CLUSTER_INFO.at.arrival * 4,
      NO_ARRIVAL,
    )
    target.wrote?.(n, 1)
  }
}

/** Cluster record `n` let go: its page left the pool. */
const release = (r: Records, n: number) => {
  r.stamped.delete(n)
  if (r.slotOf.get(n) === 0) return
  r.clusters.surfaces.drop(n)
  noteWorn(r.classes, r.classOf, n, -1)
  noteWorn(r.drawnClasses, r.drawnClassOf, n, -1)
  noteWorn(r.imprintClasses, r.imprintClassOf, n, -1)
  noteWorn(r.displacedClasses, r.displacedOf, n, -1)
  noteWorn(r.casterClocks, r.casterClocksOf, n, -1)
  for (const map of [r.pageOf, r.slotOf, r.epochOf, r.clocksOf]) map.set(n, 0)
}

/** Residency flag of a page, and the counts: the cut's candidates, the opaque pages — a blended
 *  cluster draws in the blend pass —, and the shadow maps' casters (`castsIntoMaps`). Idempotent. */
const setResident = (r: Records, page: number, rec: PageRec, resident: boolean) => {
  const { clusters } = r
  const value = resident ? 1 : 0
  if (clusters.residentFlag(page) === value) return
  clusters.setResidentFlag(page, value)
  clusters.noteResidencyChange(page)
  r.onResidenceChange(rec, page)
  if (!rec.transparent) clusters.candidateCount += resident ? 1 : -1
  if (castsIntoMaps(rec)) clusters.casterCount += resident ? 1 : -1
}

/** Whether the placement of packed page `page` may read it resident: an HLOD actor's while it is in a
 *  slot (`InfoTarget.seats`), any other's always. */
const seatedAt = ({ seats, placement }: InfoTarget, page: number) =>
  !seats || seats.seated(rootOfPacked(placement, page))

/** The placements that took a slot or left one since the last pass: their pages are read again, as
 *  the cache's named ones are, and their records counted where they lie now. A page flagged before
 *  its placement took the slot is entered anew: the cut read nothing of it there. A cut made again
 *  (`rebuilt`) read every flag as it was made, and its records are counted whole. */
function followSeats(r: Records, target: InfoTarget, rebuilt: boolean) {
  const { clusters } = r,
    { seats, placement } = target
  if (!seats?.moved) return
  seats.takeMoved((w, was) => {
    const base = placement.baseOfRoot[w],
      { length } = r.roots[w].pages
    clusters.placementInfo.mark(w)
    if (!rebuilt) r.shown.move(w, (base + was) >>> 0, baseOf(target, w))
    for (let page = base; page < base + length; page++) {
      const rec = r.recordOf(page)
      if (!rebuilt && rec && was === UNSEATED) {
        setResident(r, page, rec, false)
        followRefusal(r, page, rec, false)
      }
      clusters.touchPage(page)
    }
  })
}

/** Page `page`'s refusal as `refused` has it — given up for good, or taken back —: its flag, which
 *  the cut reads beside its residency (`PageResidency.refused`), noted and told when it moved. */
const followRefusal = (r: Records, page: number, rec: PageRec, seated: boolean) => {
  const { clusters } = r,
    value = seated && r.refused?.(rec) ? 1 : 0
  if (clusters.refusedFlag(page) === value) return
  clusters.setRefusedFlag(page, value)
  clusters.noteResidencyChange(page)
  r.onRefused?.(page)
}

/** The cut was made anew: its packing may rank the records otherwise, and its buffer holds none.
 *  Every record held is let go and every resident page walked, so each cluster in the pool has
 *  its record written in the new buffer — none of a page left (`PageRec.left`). The pages of an actor
 *  in a slot of the old packing and in none of this one read resident, or given up, no more: no
 *  cell waits on a flag its cut draws nothing of. */
const rebuild = (r: Records, target: InfoTarget) => {
  const { clusters } = r
  for (const [classes, of] of [
    [r.classes, r.classOf],
    [r.drawnClasses, r.drawnClassOf],
    [r.imprintClasses, r.imprintClassOf],
    [r.displacedClasses, r.displacedOf],
    [r.casterClocks, r.casterClocksOf],
  ] as const) {
    of.forEach((_, worn) => noteClass(classes, worn - 1, -1))
    of.clear()
  }
  for (const map of [r.pageOf, r.slotOf, r.epochOf, r.clocksOf]) map.clear()
  r.stamped.clear()
  r.arrived.clear()
  clusters.surfaces.clear()
  const { pages, count } = clusters.flaggedPages()
  for (let i = 0; i < count; i++) {
    const page = pages[i],
      rec = r.recordOf(page)
    if (rec && !seatedAt(target, page)) {
      setResident(r, page, rec, false)
      followRefusal(r, page, rec, false)
      continue
    }
    if (!rec || !drawsFromRecord(rec) || rec.left) continue
    const offset = clusters.offsetOf(page),
      n = infoOf(target, page)
    // A page no placement holds — room a growth has not filled — has no cluster record.
    if (n >= 0 && offset >= 0 && !awaitsPageBytes(rec)) ensure(r, n, page, rec, offset)
  }
}

/** Every record written again: the surfaces moved on. */
const rewriteAll = (r: Records) => {
  const records: number[] = []
  r.pageOf.forEach((n) => void records.push(n))
  for (const n of records) {
    const page = r.pageOf.get(n) - 1,
      rec = r.recordOf(page)
    const offset = rec ? r.clusters.offsetOf(page) : -1
    if (rec && offset >= 0) ensure(r, n, page, rec, offset)
  }
}

/** Whether page `page`, record `rec`, is read resident in the slot `offset`. */
const isResident = (target: InfoTarget, page: number, rec: PageRec, offset: number) =>
  offset >= 0 && !awaitsPageBytes(rec) && !rec.left && seatedAt(target, page)

/** Whether a record of the primitive root `rank` places is written: a placement may show it. */
const isWritten = (r: Records, target: InfoTarget, rank: number) => {
  const base = baseOf(target, rank),
    { length } = r.roots[rank].pages
  for (let i = 0; i < length; i++) if (r.slotOf.get((base + i) >>> 0) !== 0) return true
  return false
}

/** The primitives whose root enters residency stamped (`Records.arrives`), noted before any page is
 *  written: the journal may name a finer page ahead of its root. One that holds a record is none:
 *  another placement, or another root, shows it whole, and a dither would open holes there. No
 *  record is written meanwhile, so each primitive's are walked once, however many of its pages land. */
const noteArrived = (r: Records, target: InfoTarget) => {
  const { arrives, arrived, clusters } = r
  if (!arrives || !clusters.touched.count) return
  const walked = new Set<number>()
  for (let i = 0; i < clusters.touched.count; i++) {
    const page = clusters.touched.pages[i],
      rec = r.recordOf(page)
    if (!rec || clusters.residentFlag(page) === 1 || !arrives(rec)) continue
    if (!isResident(target, page, rec, clusters.offsetOf(page))) continue
    const rank = rootOfPacked(target.placement, page)
    // A copy of a mesh drawn already is told by its root's own record, before any walk of them all.
    if (rank < 0 || r.slotOf.get(infoOf(target, page)) !== 0) continue
    const base = baseOf(target, rank)
    if (arrived.has(base) || walked.has(base)) continue
    walked.add(base)
    if (!isWritten(r, target, rank)) arrived.set(base, r.clock?.() ?? 0)
  }
}

/** When page `page`, entering residency, is stamped as arrived: now for a root the session stamps;
 *  for a finer page while its root's dither runs, the root's time, so the mesh goes on appearing
 *  where the root stood; never otherwise — it replaces a row shown whole. */
const arrivalOf = (r: Records, target: InfoTarget, page: number, rec: PageRec) => {
  if (r.arrives?.(rec)) return r.clock?.() ?? 0
  if (!r.arrived.size || rec.transparent) return undefined
  const rank = rootOfPacked(target.placement, page)
  return rank < 0 ? undefined : r.arrived.get(baseOf(target, rank))
}

/** The pages the cache named, in the order of the journal (`touched`), and those a source let go
 *  for good named with them (`PageRec.left`): resident no more, their records let go whatever
 *  their slot holds — another source's pages may share it. */
const followTouched = (r: Records, target: InfoTarget) => {
  const { clusters } = r
  const { touched } = clusters
  noteArrived(r, target)
  for (let i = 0; i < touched.count; i++) {
    const page = touched.pages[i],
      rec = r.recordOf(page)
    if (!rec) continue
    const offset = clusters.offsetOf(page),
      resident = isResident(target, page, rec, offset)
    // A page that draws from no cluster record of its own, or that no placement holds, keeps none.
    const n = drawsFromRecord(rec) ? infoOf(target, page) : -1
    const wasResident = clusters.residentFlag(page) === 1
    if (n >= 0) {
      // A page entering residency is stamped as it arrives where the session asks it.
      const arrival = resident && !wasResident ? arrivalOf(r, target, page, rec) : undefined
      if (resident) ensure(r, n, page, rec, offset, arrival)
      else release(r, n)
    }
    setResident(r, page, rec, resident)
    // A page that keeps its flag but moved in its slot is still announced: the image reads it.
    if (resident && wasResident) r.onResidenceChange(rec, page)
    followRefusal(r, page, rec, seatedAt(target, page))
  }
}

/** What the cache moved and the surfaces' epoch ask of the records, written where the cut
 *  reads them; false when there is nothing to do, or no cut to write to. */
const syncRecords = (r: Records) => {
  const { clusters, follower } = r
  if (!r.cacheReady()) return false
  const target = r.target()
  if (!target) return false
  r.at = target
  clusters.clearResidencyChanges()
  follower.sync()
  const rebuilt = target.infoShift !== r.shiftHeld
  if (target.buffer !== r.bufferHeld) {
    // Another cut's, or this one's made wider (`../dag/slotGrowth.ts`), which holds the records written.
    r.bufferHeld = target.buffer
    r.stage = createInfoStage(target.device, target.buffer, CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS)
  }
  // A cut made again writes every record anew, unstamped (`rebuild`).
  if (!rebuilt) expireArrivals(r, target)
  followSeats(r, target, rebuilt)
  // What the placements show, read before a record is counted under it: a cut made again moved
  // every primitive's first record, and its records are all counted anew below.
  if (r.shown.follow(r.roots, r.baseOf, rebuilt, r.crossed) && !rebuilt) countAllShown(r, target)
  if (!follower.dirty && !clusters.touched.count && !rebuilt && r.epochHeld === clusters.infoEpoch)
    return false
  follower.dirty = false
  if (rebuilt) {
    r.shiftHeld = target.infoShift
    rebuild(r, target)
  }
  followTouched(r, target)
  if (!rebuilt && r.epochHeld !== clusters.infoEpoch) rewriteAll(r)
  r.epochHeld = clusters.infoEpoch
  r.stage!.flush(target.measure, target.wrote)
  clusters.clearTouched()
  return true
}

/** Bytes of the pass's own tables, a few words for each record written. */
const recordBytes = (r: Records) =>
  r.imprintClassOf.byteLength +
  r.pageOf.byteLength +
  r.slotOf.byteLength +
  r.epochOf.byteLength +
  r.classOf.byteLength +
  r.displacedOf.byteLength +
  r.drawnClassOf.byteLength +
  r.clocksOf.byteLength +
  r.casterClocksOf.byteLength +
  r.shown.bytes +
  r.clusters.surfaces.hostBytes

/** What the clusters' residency is made over (`createClusterResidency`). */
export interface ClusterResidencyOptions {
  clusters: ClusterState
  packedPages: PageList
  /** The roots the pages are placed by, in the packing's ranks: what each shows is read off them. */
  roots: readonly ShownRoot[]
  follower: { sync(): void; dirty: boolean }
  cacheReady: () => boolean
  target: () => InfoTarget | undefined
  write: ReturnType<typeof createInfoWriter>
  classes: PresentClasses
  drawnClasses: PresentClasses
  imprintClasses: PresentClasses
  displacedClasses: PresentClasses
  casterClocks: PresentClasses
  /** Called when a page enters residency, leaves it or moves in its slot. */
  onResidenceChange: (rec: PageRec, page: number) => void
  /** Whether a page was given up for good — its bytes never come (`../residency/queue.ts`,
   *  `refused`) —, read as the journal names it: whoever gives one up or takes it back names its
   *  pages there (`touchPage`). None: no page is. */
  refused?: (rec: PageRec) => boolean
  /** Called when a page's refusal moved, once it is flagged. */
  onRefused?: (page: number) => void
  /** Whether a page record entering residency is stamped as it arrives (`../../visibility/arrival.ts`):
   *  none where not given. */
  arrives?: (rec: PageRec) => boolean
  /** The image's own clock, seconds (`GraphClocks.realTime`): what a stamp is taken and cleared by. */
  clock?: () => number
}

/**
 * THE RESIDENCY OF THE CLUSTERS THE CUT DRAWS. A packed page is resident for the cut once its bytes
 * are in their pool slot (`offsetOf`, `awaitsPageBytes`) and, for an opaque cluster or a blended
 * one the maps or the imprints draw (`drawsFromRecord`), its cluster record — the words every placement of it shares: its
 * slot, its geometry, its surface — is written
 * where the GPU reads it (`../dag/info/clusterInfoLayout.ts`). The record is written in the pass
 * that flags the page, so the cut that reads the flag reads the record: no cluster waits for a
 * row, none is claimed from a table, none is a late page.
 *
 * What the pass reads is the journal of the pages the cache named since its last pass
 * (`./journal.ts`): a page that arrived, left or moved. A record is made once for the placements
 * that share it (a page array's cluster, `PackedDag.infoShift`), written again when its slot moves
 * or when the surfaces' epoch moved (`ClusterState.infoEpoch`), and let go with the page that
 * held it, or once its source let it go for good (`PageRec.left`), the page named by that source
 * (`../../placement/append/classMoveParked.ts`): its classes leave every count, though its slot
 * stays for the source that shares it. Written in runs, one `writeBuffer` for every record that
 * touches the next (`./infoStage.ts`). A cut made again (`infoShift`, its own) has every record of the pool written anew.
 * The classes the records wear are counted for the material pass (`PresentClasses`), apart those a capture
 * of the imprints shades, the blended clusters the imprints draw among them (`drawsIntoImprints`), and apart the
 * classes of those the tessellation takes — displaced, and none a line, a sprite or a voxel brick
 * (`UNTESSELLATED`) —, which shade through the displaced pipelines (`../../visibility/tessellation/prismFrame.ts`).
 * Beside them, what a placement shows (`./shownPrimitives.ts`): the classes of the records a view
 * draws (`drawnClasses`), and the clocks the raster outputs of the shadow casters' surfaces read
 * (`casterClocks`, a tally of the masks of `InfoWritten.clocks` over the records the maps draw,
 * `castsIntoMaps`) — what moves an image and a shadow. A record counts there while one placement
 * of its primitive shows it — not parked, and for the views not hidden, for the casters marked to
 * cast into the maps (`showsOf`) —, read as the roots are written (`rootsRevision`), and leaves with
 * its record. A page entering residency where the session asks it (`arrives`) has its record stamped
 * as it arrives, the stamp cleared word by word once its dither ran (`../../visibility/arrival.ts`).
 * Beside its residency, each page named is flagged given up for good or not, as
 * `refused` has it (`followRefusal`): a root whose bytes never come holds its sibling roots back no
 * longer in the cut (`../cut/readiness.ts`, `refuse`).
 */
export function createClusterResidency(options: ClusterResidencyOptions) {
  const { clusters } = options
  const r: Records = {
    ...options,
    recordOf: createPageCatalogue(options.packedPages).recordOf,
    pageOf: createSparseInts(),
    slotOf: createSparseInts(),
    epochOf: createSparseInts(),
    classOf: createSparseInts(),
    drawnClassOf: createSparseInts(),
    imprintClassOf: createSparseInts(),
    displacedOf: createSparseInts(),
    clocksOf: createSparseInts(),
    casterClocksOf: createSparseInts(),
    shown: createShownPrimitives(),
    at: undefined,
    baseOf: (rank) => baseOf(r.at!, rank),
    crossed: (base, length) => crossedAt(r, base, length),
    bufferHeld: undefined,
    shiftHeld: undefined,
    epochHeld: 0,
    stage: undefined,
    stamped: new Map(),
    arrived: new Map(),
  }
  return joined({
    sync: () => syncRecords(r),
    /** Whether the pass is owed: the cache moved a page, or the surfaces' epoch did. None is while
     *  there is no cut to write to — a scene without a cluster DAG, its background, its sky and its
     *  unpaged surfaces alone —: the cut made once one joins has every record written anew. */
    get owed() {
      if (!r.target()) return false
      const seats = r.target()?.seats
      return clusters.touched.count > 0 || r.epochHeld !== clusters.infoEpoch || !!seats?.moved
    },
    /** Whether the cut under way was taken without a page the pool holds: one the cache moved since, or all of
     *  them, no record written yet. A cut taken again into another buffer lacks nothing, and the surfaces' epoch is
     *  not of it either: the same image writes those records before its cut. */
    get missing() {
      if (!r.target()) return false
      return clusters.touched.count > 0 || r.bufferHeld === undefined
    },
    /** Whether a record's stamp is held: a row's dither still runs, and the view draws on till it
     *  is cleared (`arrivalDither`, `../../frame/loop/everyImage.ts`). */
    get arriving() {
      return r.stamped.size > 0
    },
    get bytes() {
      return recordBytes(r)
    },
  })
}
