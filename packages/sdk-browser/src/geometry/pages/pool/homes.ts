/** Where a page lies in its STREAMING PAGE — the unit one pool slot holds, whole
 *  (`placement.ts`) —: that page's name, and the page's first byte in it. An address the pool is
 *  told none of is a streaming page alone, at its start. */
export type PageUnit = {
  /** The name of the streaming page. */
  unit: string
  /** The first byte of the address in that streaming page. */
  offset: number
}
/** Each address's streaming page, as the pool reads it (`../../rows/page/pageSlots.ts`, the census's
 *  `units`): live, a source added to the session joining it in place. */
export type PageUnitsOf = (address: string) => PageUnit | undefined

/** A streaming page's own place in a pool that holds the whole catalogue: its first byte and
 *  width. */
export type PageHome = {
  /** Its first byte in the pool. */
  offset: number
  /** Its width, in bytes. */
  bytes: number
}
/** Bytes no home holds any more, within the homes' span: `bytes` from `offset`. */
export type HomeHole = {
  /** Where the hole starts, in bytes from the start of the span. */
  offset: number
  /** The hole's width, in bytes. */
  bytes: number
}

/** Every streaming page's home by name, the bytes they span together, and the holes the homes let
 *  go left in that span. */
export type PageHomes = {
  /** Each streaming page's home, by name. */
  homes: ReadonlyMap<string, PageHome>
  /** The bytes the homes span: their holes included. */
  bytes: number
  /** The holes, in the order of their offsets, none touching another nor the span's end. */
  holes?: HomeHole[]
}

/**
 * Each streaming page's own width — the end of its last page, padded to a word — and its home,
 * one after the other in the catalogue's order: its place while the pool holds the catalogue's
 * bytes (`placement.ts`), each of its pages at its offset there. Every reader reaches a page
 * through its offset (`../../residency/residencyFollow.ts`); a decode that reads a word past a
 * page's end keeps none of its bits (`homesDecode.test.ts`), so what lies after a page, a
 * neighbour or nothing, changes no value. `undefined` for a catalogue of no bytes: slots of the
 * widest hold it.
 */
export function pageHomes(widths: ReadonlyMap<string, number>): PageHomes | undefined {
  const homes: PageHomes = { homes: new Map<string, PageHome>(), bytes: 0 }
  extendHomes(homes, widths)
  return homes.bytes > 0 ? homes : undefined
}

/** The span homes are laid in and the holes in it: what a home added takes (`homeAt`). */
type Span = { bytes: number; holes?: HomeHole[] }

/** `homes`, a home added for each streaming page of `widths` it does not name: in the first hole
 *  that holds it, else behind the others; the pages it holds keep their offset and their width,
 *  and the pool that holds the catalogue grows by the bytes no hole took. `homes` is the owner's,
 *  written in place; none is made of an empty catalogue (`pageHomes`) but by it. A streaming page
 *  named already, wider here, is refused: a page that grew keeps no place. */
export function extendHomes(homes: PageHomes, widths: ReadonlyMap<string, number>) {
  const held = homes.homes as Map<string, PageHome>
  extendSpan(
    homes,
    widths,
    (key) => held.get(key),
    (key, home) => held.set(key, home),
  )
}

/** Each streaming page of `widths` that `homeOf` names no home of laid in `span` (`homeAt`), its
 *  home told `place`; one named, wider here, refused (`extendHomes`). */
function extendSpan(
  span: Span,
  widths: ReadonlyMap<string, number>,
  homeOf: (key: string) => PageHome | undefined,
  place?: (key: string, home: PageHome) => void,
) {
  for (const [key, width] of widths) {
    if (!Number.isSafeInteger(width) || width < 0 || width % 4) throw new Error('INVALID_PAGE_HOME')
    const home = homeOf(key)
    if (home) {
      if (width > home.bytes) throw new Error('PAGE_HOME_OUTGROWN')
      continue
    }
    const offset = homeAt(span, width)
    place?.(key, { offset, bytes: width })
  }
}

/** The offset of a home of `width` bytes: the first hole that holds it, what it leaves of the hole
 *  kept, else the span's end, the span grown by it. */
function homeAt(span: Span, width: number) {
  const holes = span.holes ?? []
  const at = holes.findIndex((hole) => hole.bytes >= width)
  if (at < 0) {
    span.bytes += width
    return span.bytes - width
  }
  const hole = holes[at],
    offset = hole.offset
  hole.offset += width
  hole.bytes -= width
  if (!hole.bytes) holes.splice(at, 1)
  return offset
}

/** `homes` without those of the streaming pages `units` names: each home a hole the next pages
 *  take (`extendHomes`), joined with the holes beside it; the holes at the span's end given back,
 *  the span shrunk to its last home. `homes` is the owner's, written in place.
 *  @internal Read by homesFree.test.ts. */
export function freeHomes(homes: PageHomes, units: Iterable<string>) {
  const held = homes.homes as Map<string, PageHome>
  const holes = (homes.holes ??= [])
  for (const unit of units) {
    const home = held.get(unit)
    if (!home) continue
    held.delete(unit)
    if (home.bytes) holes.push({ offset: home.offset, bytes: home.bytes })
  }
  joinHoles(homes, holes)
}

/** `holes`, `span`'s, in the order of their offsets, those beside each other one, the one at the
 *  span's end given back: the span shrunk to its last home. */
function joinHoles(span: Span, holes: HomeHole[]) {
  holes.sort((a, b) => a.offset - b.offset)
  let kept = 0
  for (const hole of holes) {
    const last = holes[kept - 1]
    if (last && last.offset + last.bytes === hole.offset) last.bytes += hole.bytes
    else holes[kept++] = hole
  }
  holes.length = kept
  const tail = holes[kept - 1]
  if (tail && tail.offset + tail.bytes === span.bytes) {
    span.bytes = tail.offset
    holes.length = kept - 1
  }
}

/** The bytes `homes` would span with the homes of `freed` let go (`freeHomes`) and those of
 *  `widths` added (`extendHomes`), `homes` left as it is: its holes alone are copied, never its
 *  homes — what a question of the layout asks, where the layout itself copies them once. */
export function joinedSpan(
  homes: PageHomes | undefined,
  freed: ReadonlySet<string>,
  widths: ReadonlyMap<string, number> | undefined,
) {
  if (!homes) {
    const span = { bytes: 0 }
    if (widths) extendSpan(span, widths, () => undefined)
    return span.bytes
  }
  const holes = homes.holes?.map((hole) => ({ ...hole })) ?? []
  for (const unit of freed) {
    const home = homes.homes.get(unit)
    if (home?.bytes) holes.push({ offset: home.offset, bytes: home.bytes })
  }
  const span = { bytes: homes.bytes, holes }
  joinHoles(span, holes)
  const held = homes.homes
  if (widths) extendSpan(span, widths, (key) => (freed.has(key) ? undefined : held.get(key)))
  return span.bytes
}

/** A copy of `homes` its owner writes apart: its homes and holes as they stand.
 *  @internal Read by homesFree.test.ts. */
export const copyHomes = (homes: PageHomes): PageHomes => ({
  homes: new Map(homes.homes),
  bytes: homes.bytes,
  holes: homes.holes?.map((hole) => ({ ...hole })),
})

/** The pool's `homes` with those of the streaming pages `released` names holes (`freeHomes`) and
 *  the homes of those `widths` names in them or behind (`extendHomes`), as a copy: `homes` itself is
 *  the held layout's, handed back as it is where neither changes it. None where they span no byte —
 *  every page let go —, as `pageHomes` makes none: slots of the widest hold such a catalogue, never
 *  a buffer of no bytes, which no storage binding takes. */
export function joinedHomes(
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
