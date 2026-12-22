import type { GpuPageContext, ResidentPage } from './types.ts'
import { ledgerReplacing } from '../../../gpu/core/deviceLedger.ts'
import { grownByCopy } from '../../../gpu/core/tableGrowth.ts'
import { evictResident } from './commit.ts'
import { checkBudget, storageBufferCap } from '../../../session/memory/pools.ts'
import {
  copyHomes,
  extendHomes,
  freeHomes,
  joinedSpan,
  pageHomes,
  type PageHomes,
} from './homes.ts'
import { createPlacement, poolBytes, type Placement, type RootSlots } from './placement.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'
import { grownLength } from '../../../../../math/src/sequence/resized.ts'

/** Bytes of a pool of `slots` streaming pages of `pageBytes` at most, its homes spanning
 *  `homeBytes`, `roots` its root region (`poolBytes`), refused past one storage binding. */
export const pageBufferBytes = (
  device: GPUDevice,
  pageBytes: number,
  slots: number,
  homeBytes?: number,
  roots?: RootSlots,
) => {
  checkBudget(slots, 'INVALID_PAGE_BUDGET')
  if (roots && !rootsFit(roots, slots)) throw new Error('INVALID_PAGE_BUDGET')
  const size = poolBytes(pageBytes, slots, homeBytes, roots)
  if (size > storageBufferCap(device.limits)) throw new Error('INVALID_PAGE_BUDGET')
  return size
}

/** Whether `roots` lies in a pool of `slots`: whole grains, no more than its slots, each a whole
 *  number of words. */
const rootsFit = ({ slots: grains, bytes }: RootSlots, slots: number) =>
  Number.isSafeInteger(grains) &&
  grains >= 0 &&
  grains <= slots &&
  (grains === 0 || (Number.isSafeInteger(bytes) && bytes >= 4 && bytes % 4 === 0))

export const createPageBuffer = (
  device: GPUDevice,
  size: number,
  label = 'Trillion3D geometry page cache',
) =>
  device.createBuffer({
    label,
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  })

/** A streaming page the pool holds: its name, its first byte, one of its pages' keys — whether a
 *  root grain holds it (`placement.ts`, `rooted`) —, its resident pages, and its rank — 0 for one
 *  of the root cover, 1 for one pinned, 2 for another — and latest arrival. */
type HeldUnit = {
  unit: string
  start: number
  key: string
  pages: ResidentPage[]
  rank: number
  latest: number
}

/** The streaming pages `old` holds, with the pages `resident` holds in each, ranked only when some
 *  must leave (`fits` false): the root cover's first, then the pinned ones, then the others, each
 *  the most recent arrival first: a smaller pool gives up the oldest arrivals. */
function heldUnits(context: GpuPageContext, old: Placement, fits: boolean): HeldUnit[] {
  const { resident, eviction, cover } = context
  const units: HeldUnit[] = []
  for (const [unit, { start, keys }] of old.placed) {
    const pages = [...keys].flatMap((key) => resident.get(key) ?? [])
    const rank = minOf(
      pages.map((page) => (cover.has(page.key) ? 0 : eviction.isPinned(page.key) ? 1 : 2)),
    )
    const latest = maxOf(pages.map((page) => page.generation))
    const [key] = keys
    units.push({ unit, start, key, pages, rank, latest })
  }
  if (!fits) units.sort((a, b) => a.rank - b.rank || b.latest - a.latest)
  return units
}

/** The catalogue a pool is laid out for when pages join it: the width the widest streaming page
 *  asks, and the width of each streaming page new to it (`extendHomes`). */
export type GrownPages = {
  /** The width the widest streaming page asks, in bytes. */
  pageBytes: number
  /** The width of each streaming page new to the pool. */
  widths: ReadonlyMap<string, number>
}

type Planned = { held: HeldUnit; start: number; bytes: number }

/** The bytes of the buffer a pool takes for a layout of `exact` bytes, `most` the room its budget
 *  gives it (`geometryRoomBytes`; the layout's own where none is said): the buffer held while the
 *  layout fits it within `most` and fills more than a quarter of it; past it, twice it at least
 *  (`grownLength`); a layout fallen to a quarter of it or a room fallen under it, twice the layout:
 *  never past `most` nor under the layout, a whole number of words. The pages a join brings land in
 *  the room the last growth left, and a join that brings what a release let go — a cell merged
 *  again — keeps the buffer: the pool is laid out in a new buffer a logarithmic number of times
 *  however many join, and a demand must double, or fall to a quarter, between two. */
function bufferBytes(held: number, exact: number, most = exact) {
  if (exact <= held && held <= most && 4 * exact > held) return held
  const grown = exact > held ? grownLength(held, exact) : 2 * exact
  return Math.max(exact, Math.floor(Math.min(grown, most) / 4) * 4)
}

/** What a resize to `slots` lays the pool out with, its homes spanning `homeBytes`
 *  (`joinedHomeBytes`): the width the widest streaming page asks and the bytes of its buffer
 *  (`bufferBytes`). */
function layoutOf(
  context: GpuPageContext,
  slots: number,
  grown: GrownPages | undefined,
  roots: RootSlots,
  most: number | undefined,
  homeBytes: number | undefined,
) {
  const pageBytes = Math.max(context.pageBytes, grown?.pageBytes ?? context.pageBytes)
  const exact = pageBufferBytes(context.device, pageBytes, slots, homeBytes, roots)
  return { pageBytes, bytes: bufferBytes(context.buffer.size, exact, most) }
}

/** The bytes of the buffer `resizeGpuPages` would lay the pool out in for the same arguments: the
 *  one it holds where the layout fits it, a new one's otherwise — what a probe of the device asks,
 *  the homes' span asked alone, never their copy (`joinedHomeBytes`). */
export const resizedBytes = (
  context: GpuPageContext,
  slots: number,
  grown?: GrownPages,
  roots = context.roots,
  most?: number,
) => layoutOf(context, slots, grown, roots, most, joinedHomeBytes(context, grown?.widths)).bytes

/** The layout first, nothing moved yet: where each streaming page held keeps its place in
 *  `placement`, and whether any moved. */
function planLayout(
  context: GpuPageContext,
  old: GpuPageContext['placement'],
  placement: GpuPageContext['placement'],
  bytes: number,
) {
  let total = 0
  for (const unit of old.placed.keys()) total += placement.widthOf(unit)
  const plan: Planned[] = []
  let moved = false
  for (const held of heldUnits(context, old, total <= bytes)) {
    const start = placement.keep(held.unit, held.start, held.key)
    for (const page of held.pages) if (start >= 0) placement.hold(page.key)
    const copied = Math.min(old.widthOf(held.unit), placement.widthOf(held.unit))
    plan.push({ held, start, bytes: copied })
    if (start !== held.start) moved = true
  }
  return { plan, moved }
}

/** Each streaming page of `plan` moved to its new place or evicted, every page logged; the runs
 *  to copy — old start, new start, width — gathered into `runs`. Returns the evicted keys. */
function movePlanned(context: GpuPageContext, plan: Planned[], runs: number[]) {
  const evicted: string[] = []
  for (const { held, start, bytes: width } of plan.sort((x, y) => x.held.start - y.held.start)) {
    if (start < 0) {
      for (const page of held.pages) {
        evictResident(context, page, 'resize')
        evicted.push(page.key)
      }
      continue
    }
    const at = runs.length - 3
    if (at >= 0 && runs[at] + runs[at + 2] === held.start && runs[at + 1] + runs[at + 2] === start)
      runs[at + 2] += width
    else runs.push(held.start, start, width)
    if (start === held.start) continue
    for (const page of held.pages) {
      page.offset += start - held.start
      context.changes.placed(page.key, page.offset)
    }
  }
  return evicted
}

/**
 * The pool changes size WITHOUT losing what it holds, through its one allocator (`placement.ts`):
 * a new layout of the new bytes, the streaming pages placed in it in rank — the root cover's
 * first, which a pool never goes below, then the pinned ones, then the latest arrivals
 * (`heldUnits`; no rank when they all fit) —, each where it was when that slot is free, at its
 * home when the pool comes to hold the catalogue, else in a free slot; one no slot takes is
 * evicted, every page of it. Every page that moved is logged as an ordinary arrival
 * (`residencyLog.ts`). The streaming pages are copied into the new buffer in runs: one that keeps
 * its place beside one that does too is one copy, so a pool that grows behind its pages copies
 * them in one; a pool whose bytes and places all stay keeps its buffer. Returns the evicted keys,
 * pinned included: the caller unpins them on its side.
 *
 * Pages joined the catalogue (`grown`): the homes of their streaming pages are added behind the
 * others; a wider widest streaming page widens every slot. `roots`, the new root region
 * (`placement.ts`), keeps the one in place when absent: the root pages take its grains. `most`, the
 * room the pool's budget gives it (`geometryRoomBytes`), is the room its buffer may grow into
 * (`bufferBytes`): a join whose pages fit the room keeps the buffer and copies nothing.
 */
export function resizeGpuPages(
  context: GpuPageContext,
  slots: number,
  grown?: GrownPages,
  roots = context.roots,
  most?: number,
): string[] {
  const { device, resident } = context
  // The pages staged are installed into the pool as it is, before it is copied.
  context.install.flush()
  // The homes as a copy: a buffer the device refuses leaves the pool's homes as they were.
  const homes = joinedHomes(context.homes, grown?.widths, context.released)
  const { pageBytes, bytes } = layoutOf(context, slots, grown, roots, most, homes?.bytes)
  if (joinsInPlace(context, homes, pageBytes, bytes)) {
    context.homes = homes
    context.slots = slots
    context.roots = roots
    return []
  }
  const old = context.placement
  const { units, rootUrls } = context
  const placement = createPlacement({
    bytes,
    widest: pageBytes,
    ...{ homes, units, roots, rootUrls, resident },
  })
  const { plan, moved } = planLayout(context, old, placement, bytes)
  const next =
    moved || bytes !== context.buffer.size
      ? ledgerReplacing(device, context.buffer.size, () => createPageBuffer(device, bytes))
      : context.buffer
  const runs: number[] = []
  const evicted = movePlanned(context, plan, runs)
  if (next !== context.buffer) {
    const held = context.buffer
    context.buffer = next
    grownByCopy(
      device,
      [held],
      (encoder) => {
        for (let i = 0; i < runs.length; i += 3)
          encoder.copyBufferToBuffer(held, runs[i], next, runs[i + 1], runs[i + 2])
      },
      'Trillion3D geometry page cache resize',
    )
  }
  context.homes = homes
  context.released.clear()
  context.placement = placement
  context.slots = slots
  context.roots = roots
  context.pageBytes = pageBytes
  return evicted
}

/** Whether a layout in `bytes` of the widest page `pageBytes` only joins the pages `homes` adds to
 *  the pool's (`joinedHomes`, none let go): the buffer and the widest page kept, the catalogue held
 *  before and after, so every streaming page keeps its home and none moves. The allocator then takes
 *  `homes` in place (`Placement.grow`): a scene whose meshes land one after the other — a terrain's
 *  ~1800 levels (#1677) — never places every page held again at each join. */
const joinsInPlace = (
  context: GpuPageContext,
  homes: PageHomes | undefined,
  pageBytes: number,
  bytes: number,
): homes is PageHomes =>
  !!homes &&
  !context.released.size &&
  bytes === context.buffer.size &&
  pageBytes === context.pageBytes &&
  context.placement.grow(homes)

/** The pool's `homes` with those of the streaming pages `released` names holes (`freeHomes`) and
 *  the homes of those `widths` names in them or behind (`extendHomes`), as a copy: `homes` itself is
 *  the held layout's, handed back as it is where neither changes it. None where they span no byte —
 *  every page let go —, as `pageHomes` makes none: slots of the widest hold such a catalogue, never
 *  a buffer of no bytes, which no storage binding takes. */
function joinedHomes(
  homes: PageHomes | undefined,
  widths: ReadonlyMap<string, number> | undefined,
  released: ReadonlySet<string>,
) {
  if (!widths?.size && !released.size) return homes
  if (!homes) return widths && pageHomes(widths)
  const joined = copyHomes(homes)
  freeHomes(joined, released)
  if (widths) extendHomes(joined, widths)
  return joined.bytes > 0 ? joined : undefined
}

/** The bytes the homes of the pool `context` holds would span with those `widths` names joined, the
 *  streaming pages the catalogue let go freed first, the homes copied by none (`joinedSpan`): what
 *  the pool's rule holds a pool holding the catalogue to (`GeometryPool.allocatedBytes`,
 *  `homeBytes`); none where they would hold none, the rule then holding it in slots as the layout
 *  does (`joinedHomes`). */
export function joinedHomeBytes(context: GpuPageContext, widths?: ReadonlyMap<string, number>) {
  const { homes, released } = context
  if (!widths?.size && !released.size) return homes?.bytes
  const bytes = joinedSpan(homes, released, widths)
  return bytes > 0 ? bytes : undefined
}
