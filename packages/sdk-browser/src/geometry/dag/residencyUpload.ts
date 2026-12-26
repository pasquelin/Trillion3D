import type { ResidencyChanges, PageResidency } from '../../gpu/core/selection.ts'
import { childBase, residentWords } from './layout.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { flipBit, hasBit, setBit } from '../../../../math/src/scalar/bits.ts'
import type { DagRoot, PackedDag } from './types.ts'
import { slotShare, slotSpans } from './pack/packSlots.ts'
import { createDagReadiness } from './readiness.ts'
import { createFinerPages, type FinerPages } from './finerPages.ts'
import { writeRanges, type RangeTarget } from './runWrites.ts'
import { infoOfPacked } from '../selection/placements.ts'

/**
 * One of the cut rule's residency bit sets: one word for thirty-two clusters, which is by itself
 * its own mirror — the comparison rereads the bit it is about to write, with no parallel array.
 * Only pages `changes` names are visited, all of them when there is none.
 * `touched` receives the word ranks touched, increasing and without repetition: those are what
 * the top writes, not the pages. Returns their count.
 */
export function updateResidencyBits(
  next: (page: number) => boolean,
  pageCount: number,
  bits: Uint32Array,
  base: number,
  changes: ResidencyChanges | undefined,
  touched: Int32Array,
) {
  let count = 0,
    last = -1
  const apply = (j: number) => {
    if (hasBit(bits, j, base) === next(j)) return
    flipBit(bits, j, base)
    const word = j >>> 5
    if (word === last) return
    touched[count++] = word
    last = word
  }
  if (changes) for (let i = 0; i < changes.count; i++) apply(changes.pages[i])
  else for (let j = 0; j < pageCount; j++) apply(j)
  return count
}

/** What the upload holds: the packing, the readiness, the bits both sets extend the cold records
 *  with, the two bit sets, the words the last apply changed (`touched`) and the cluster records it
 *  changed (`changed`), which grow to the largest change seen, and the clusters whose finer group
 *  came in (`finerPages.ts`). */
type Upload = {
  packed: PackedDag
  cold: RangeTarget
  readiness: ReturnType<typeof createDagReadiness>
  bits: Uint32Array
  sets: { values: (n: number) => boolean; base: number }[]
  touched: Int32Array
  changed: { pages: Int32Array; count: number }
  finer: FinerPages
}

/** The cold words of `packed`, which its bits open. */
const bitsOf = ({ coldWords }: PackedDag) =>
  new Uint32Array(coldWords.buffer, coldWords.byteOffset, coldWords.length)

/** Both bit sets with nothing resident at the shares from `from` on: per share, the bits its blank
 *  state raises (`readiness.blankPages`) at its cluster records — the others are down, cleared at
 *  creation and never raised since: records only grow. Costs the shares and the bits raised, never
 *  the placements nor a readiness query per page. */
function raiseBlankBits(u: Upload, from: number, end = u.readiness.shareCount) {
  const { readiness, bits } = u
  for (let s = from; s < end; s++) {
    const base = readiness.shareBase(s),
      { ready, child } = readiness.blankPages(s)
    for (const offset of ready) setBit(bits, base + offset, u.sets[0].base)
    for (const offset of child) setBit(bits, base + offset, u.sets[1].base)
  }
}

/** The slots from `at` on hold another actor, nothing of it resident: the bits of its records are
 *  its blank state's, sent. */
function reseat(u: Upload, at: number) {
  const { readiness, bits, packed } = u,
    slots = packed.slots!,
    share = slotShare(slots, at),
    [first, end] = slotSpans(slots, at, packed.worldSources[packed.shares[share]] as DagRoot).infos
  readiness.reseat(share)
  for (const { base } of u.sets)
    for (let n = first; n < end; n++) if (hasBit(bits, n, base)) flipBit(bits, n, base)
  raiseBlankBits(u, share, share + 1)
  sendBits(u, first, end)
}

/** The words the bits of the shares from `from` on lie in, sent: one write per set, their records
 *  following each other. */
function sendShareBits(u: Upload, from: number) {
  const { readiness } = u,
    end = readiness.shareCount
  if (from >= end) return
  const start = readiness.shareBase(from),
    records = readiness.shareBase(end - 1) + readiness.shareLinks(end - 1).pageCount
  sendBits(u, start, records)
}

/** The words the bits of records `start` to `end` lie in, sent: one write per set. */
function sendBits(u: Upload, start: number, end: number) {
  // Shares of no page bring no word.
  if (end <= start) return
  const { packed } = u,
    first = start >>> 5,
    last = (end - 1) >>> 5
  for (const { base } of u.sets)
    u.cold(
      (base + first) * 4,
      packed.coldWords.buffer as ArrayBuffer,
      packed.coldWords.byteOffset + (base + first) * 4,
      (last - first + 1) * 4,
    )
}

/** One write per range of the `count` sorted ranks of `touched`, `stride` words each from
 *  `base` (`writeRanges`): a thousand small writes are not worth the single one they replace. */
const upload = (u: Upload, data: Float32Array, base: number, stride: number, count: number) =>
  writeRanges(u.cold, u.touched, count, { data, sourceBase: base, targetBase: base, stride })

/** Whether a cluster record of `changed` was ready, or its children were, and no longer is: it
 *  voids the cuts that may draw it, read on the bits before they follow; one that only arrived, or
 *  whose children did, voids none. */
function withdrawnIn(u: Upload) {
  const { bits, readiness, changed } = u
  for (let i = 0; i < changed.count; i++) {
    const n = changed.pages[i]
    if (
      (hasBit(bits, n, 0) && !readiness.isReady(n)) ||
      (hasBit(bits, n, u.sets[1].base) && !readiness.isChildReady(n))
    )
      return true
  }
  return false
}

/** Names each cluster record of `changed` that was ready with its finer group missing — drawn for
 *  want of it — and whose finer group is ready now, read on the bits before they follow. */
function noteFinerIn(u: Upload) {
  const { bits, readiness, changed, finer } = u
  for (let i = 0; i < changed.count; i++) {
    const n = changed.pages[i]
    if (hasBit(bits, n, 0) && !hasBit(bits, n, u.sets[1].base) && readiness.isChildReady(n))
      finer.note(n)
  }
}

/** `next` applied: false when no cluster record moved — a send in which nothing moved returns at
 *  once —, else whether one was withdrawn or all only gained. */
function applyResidency(u: Upload, next: PageResidency, changes?: ResidencyChanges) {
  const { packed, changed } = u
  const settled = u.readiness.apply(next, changes)
  if (!settled.pages.length) return false
  const most = settled.pages.length
  if (changed.pages.length < most) changed.pages = resized(changed.pages, most)
  if (u.touched.length < most) u.touched = resized(u.touched, most)
  changed.pages.set(settled.pages)
  changed.count = most
  const withdrawn = withdrawnIn(u)
  noteFinerIn(u)
  for (const { values, base } of u.sets)
    upload(
      u,
      packed.coldWords,
      base,
      1,
      updateResidencyBits(values, packed.pageCount, u.bits, base, changed, u.touched),
    )
  return withdrawn ? ('withdrawn' as const) : ('gained' as const)
}

/** The upload of `packed` with nothing resident yet: both bit sets are written whole, once, from the
 *  readiness's state with nothing resident. From then on only what moves is. */
function blankUpload(packed: PackedDag, cold: RangeTarget) {
  const pageCount = packed.pageCount,
    // Both bit sets, which open the cold table.
    bitWords = 2 * residentWords(pageCount)
  const readiness = createDagReadiness(packed)
  const u: Upload = {
    packed,
    cold,
    readiness,
    // The bits extend the cold records in their buffer: one view, mirror and write source.
    bits: bitsOf(packed),
    sets: [
      { values: readiness.isReady, base: 0 },
      { values: readiness.isChildReady, base: childBase(pageCount) },
    ],
    touched: new Int32Array(8),
    changed: { pages: new Int32Array(8), count: 0 },
    finer: createFinerPages(packed),
  }
  u.bits.fill(0, 0, bitWords)
  raiseBlankBits(u, 0)
  cold(0, u.bits.buffer as ArrayBuffer, u.bits.byteOffset, bitWords * 4)
  return u
}

/**
 * The kernel's residency, kept by difference: the pool's per-page residency goes in, the cut
 * rule's two bit sets — a bit a share's cluster record, which every placement of the share reads —
 * come out (`readiness.ts`), and only the word ranges that changed are written. Returns whether
 * anything did. Its change lists grow to the largest change seen, never to the catalogue nor to
 * the placements.
 */
export function createDagResidencyUpload(resources: { packed: PackedDag; cold: RangeTarget }) {
  const { packed, cold } = resources,
    u = blankUpload(packed, cold),
    { readiness } = u
  const apply = (next: PageResidency, changes?: ResidencyChanges) =>
    applyResidency(u, next, changes)
  const recordOf = (page: number) => infoOfPacked(packed.pageIndex, packed.infoShift, page)
  return Object.defineProperties(apply, {
    /** The clusters whose finer group came in (`finerPages.ts`). */
    finer: { value: u.finer },
    /** Bytes of the host tables: the readiness, this upload's change lists and the finer pages'. */
    hostBytes: {
      get: () =>
        readiness.hostBytes + u.touched.byteLength + u.changed.pages.byteLength + u.finer.hostBytes,
    },
    /** The cut rule's residency of a packed page: its share's (`readiness.ts`). */
    isReady: { value: (page: number) => readiness.isReady(recordOf(page)) },
    isChildReady: { value: (page: number) => readiness.isChildReady(recordOf(page)) },
    /** The shares a growth appended join, nothing of theirs resident; a placement appended to a
     *  share known reads its bits (`runtime/runtimeAppend.ts`). The cold words are the packing's, wider
     *  where the shares are slots it took (`slotGrowth.ts`). */
    append: {
      value: () => {
        u.bits = bitsOf(packed)
        const from = readiness.append()
        raiseBlankBits(u, from)
        sendShareBits(u, from)
      },
    },
    /** Whether slot `at` still holds a page resident of the actor that leaves it, or one given up. */
    slotHeld: { value: (at: number) => readiness.holds(slotShare(packed.slots!, at)) },
    /** The actor that took slot `at` reads nothing resident (`runtime/runtimeSeats.ts`). */
    reseat: { value: (at: number) => reseat(u, at) },
  }) as typeof apply & {
    readonly finer: FinerPages
    readonly hostBytes: number
    readonly isReady: (page: number) => boolean
    readonly isChildReady: (page: number) => boolean
    readonly append: () => void
    readonly slotHeld: (at: number) => boolean
    readonly reseat: (at: number) => void
  }
}
