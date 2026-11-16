import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import { createTileCounters } from '../counters.ts'
import { createTileGrowth } from '../growth.ts'
import { createResidencyBias } from '../residencyBias.ts'
import { textureDisposals, textureJournals } from '../../../../../sdk-core/src/texture/writes.ts'
import { HEADERS_SWITCHED, HEADERS_WRITTEN } from '../sampling/samplingHeaders.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import type { TileTexture } from '../tileTexture.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import {
  createHeldSources,
  createSamplingFollow,
  openStreamerAtlases,
  type StreamedFiltering,
  type TileStreamerOptions,
} from './streamerParts.ts'
import { closeResidency, heldApart, holdsTexture, letGoTexture } from './devicePages.ts'
import { createSlotCoverage, type SlotCoverage } from '../slotCoverage.ts'

/** What a session sitting on a residency is told of what moves under every seat, and what it is
 *  asked: the hooks its world answers with (`../../../frame/prepare/textureSteps.ts`). */
export type SeatHooks = Pick<
  TileStreamerOptions,
  'onFailure' | 'onPictureSize' | 'onPictureMoved' | 'onColorChanged' | 'filtering'
> & {
  /** Another seat laid the page tables out again: what binds them is bound anew. */
  onTablesMoved?: () => void
  /** `texture`, which this seat wears, is resident on another residency too — another device, or
   *  pools of another encoding —: held twice, said once a texture (`heldApart`). */
  onHeldApart?: (texture: Texture, reason: string) => void
  /** `texture`, which this seat held at `slot`, was disposed: its slot is given back for every
   *  seat, which draws its material without it. */
  onDisposed?: (kind: 'color' | 'data', texture: Texture, slot: number) => void
}

/** A seat as the residency keeps it: its hooks, and its own parts the residency moves — the
 *  feedback counting every rank of the tables, the requests read from it, the pixels each slot
 *  filled in its last feedback, and whether a sampling switch waits for it. */
export type Seat = {
  readonly hooks: SeatHooks
  grow(ranks: number): void
  reset(): void
  coverageOf(atlas: WebgpuTileAtlas): SlotCoverage
  switched: boolean
}

type Kind = 'color' | 'data'

/** Where a slot's tiles come from, as one seat drew it: the same tiles as another seat's when the
 *  texture, its geometry, its lane, its tap and its texels are (`sameTiles`). */
type Source = TileTexture['source']

/** The seats holding each slot of an atlas, each with the source it drew the slot from. */
type Holders = Map<number, Map<Seat, Source>>

/** What names a source's texels: the host's picture, or the cook's chain by its hash and atlas — a
 *  whole chain in bytes carries them (`../catalogue.ts`) —, else the tail itself. */
function namesOf(source: Source): unknown {
  if (source.kind === 'host') return source.map
  if (source.kind === 'baked') return `${source.sha256}/${source.atlas}`
  const chain = source.tail as Partial<{ sha256: string; atlas: number }>
  return chain.sha256 === undefined ? source.tail : `${chain.sha256}/${chain.atlas}`
}

/** Whether two sources give the same texels, whichever cache reads them. */
const sameSource = (a: Source, b: Source) => a.kind === b.kind && namesOf(a) === namesOf(b)

/** Whether `held`, a live slot, gives the tiles `entry` asks: one texture record, laid out, laned
 *  and tapped alike, its texels from the same source. */
const sameTiles = (held: TileTexture, entry: TileTexture) =>
  !held.retired &&
  held.texture === entry.texture &&
  held.lane === entry.lane &&
  held.tap === entry.tap &&
  held.layout.width === entry.layout.width &&
  held.layout.height === entry.layout.height &&
  sameSource(held.source, entry.source)

/** One stable filtering for every seat: the most reads any asks, taps where any asks them. */
function mergedFiltering(seats: ReadonlySet<Seat>) {
  let held: StreamedFiltering | undefined
  return (): StreamedFiltering => {
    // One seat: its own object, compared by identity as ever.
    if (seats.size === 1) return seats.values().next().value!.hooks.filtering()
    let ceiling = 1,
      taps = false
    for (const seat of seats) {
      const asked = seat.hooks.filtering()
      ceiling = Math.max(ceiling, asked.ceiling)
      taps ||= asked.taps
    }
    if (held?.ceiling !== ceiling || held.taps !== taps) held = { ceiling, taps }
    return held
  }
}

/** The pixels each slot filled in every seat's last feedback, summed into a slot coverage of each
 *  atlas kept from image to image: what the residency bias weighs the textures by
 *  (`../residencyBias.ts`). One seat: its own. A seat at rest keeps its last coverage: its world still
 *  draws those textures while its camera stands. */
function mergedCoverage(seats: ReadonlySet<Seat>) {
  const merged = new Map<WebgpuTileAtlas, ReturnType<typeof createSlotCoverage>>()
  return (atlas: WebgpuTileAtlas): SlotCoverage => {
    if (seats.size === 1) return seats.values().next().value!.coverageOf(atlas)
    let sum = merged.get(atlas)
    if (!sum) merged.set(atlas, (sum = createSlotCoverage()))
    sum.begin()
    for (const seat of seats) {
      const { named, pixels } = seat.coverageOf(atlas)
      for (let i = 0; i < named.count; i++) sum.add(named.list[i], pixels[named.list[i]])
    }
    return sum
  }
}

/** Each seat's hook `name`, called with `args`: what moves under every seat is told to each. */
function told<K extends 'onFailure' | 'onPictureSize' | 'onPictureMoved' | 'onColorChanged'>(
  seats: ReadonlySet<Seat>,
  name: K,
) {
  return (...args: Parameters<NonNullable<SeatHooks[K]>>) => {
    for (const seat of seats)
      (seat.hooks[name] as ((...a: typeof args) => void) | undefined)?.(...args)
  }
}

/** The parts of the pages every seat reads: the atlases, the clock their places are stamped at, the
 *  sources and what they sent, the follow of the texture records, the growth of the tables. */
function openParts(options: TileStreamerOptions, seats: ReadonlySet<Seat>) {
  const { device } = options
  const stamp = { clock: 1, atlases: [] as WebgpuTileAtlas[] }
  const { color, data } = openStreamerAtlases(device, options, () => stamp.clock)
  const atlases: [WebgpuTileAtlas, WebgpuTileAtlas] = [color, data]
  stamp.atlases = atlases
  /** What the sources count beside the seats' passes: the working textures built, the bytes sent. */
  const tally = createTileCounters()
  const colorChanged = told(seats, 'onColorChanged')
  const onFailure = told(seats, 'onFailure'),
    onPictureSize = told(seats, 'onPictureSize'),
    onPictureMoved = told(seats, 'onPictureMoved')
  const sources = createHeldSources(
    device,
    { ...options, onFailure, onPictureSize, onPictureMoved },
    tally,
  )
  const follow = createSamplingFollow(
    device,
    atlases,
    sources,
    colorChanged,
    mergedFiltering(seats),
  )
  const growth = createTileGrowth(
    { device, onColorChanged: colorChanged },
    {
      ...{ color, data, sources, flushAll: follow.flushAll, followHeaders: follow.followHeaders },
      feedback: { grow: (ranks) => seats.forEach((seat) => seat.grow(ranks)) },
      resetRequests: () => seats.forEach((seat) => seat.reset()),
    },
  )
  const atlasOf = (kind: Kind) => (kind === 'color' ? color : data)
  return { color, data, atlases, atlasOf, stamp, tally, colorChanged, sources, follow, growth }
}

type Parts = ReturnType<typeof openParts>
/** What the page's registry reads of a residency (`devicePages.ts`). */
type Registered = Parameters<typeof holdsTexture>[1]

/** The seats holding each slot of each kind (`slotHolders`). */
type SlotsHeld = Record<Kind, Holders>

/** The slot's source, the leaving seat's, becomes a holder's: its texels are the same; the leaving
 *  seat's cache read from no more. */
function handOver({ atlasOf, sources }: Parts, kind: Kind, slot: number, held: Map<Seat, Source>) {
  const entry = atlasOf(kind).textures[slot]
  sources.letGo(entry)
  entry.source = held.values().next().value!
  sources.hold(entry)
}

/** Every slot of a texture of `disposed` given back, whoever holds it: each holder told. */
function dropDisposed(
  { atlases, growth }: Parts,
  holders: SlotsHeld,
  registered: Registered,
  disposed: Set<Texture>,
) {
  for (const texture of disposed)
    for (const atlas of atlases)
      atlas.textures.forEach((entry, slot) => {
        if (slot === 0 || entry.retired || entry.texture !== texture) return
        const held = holders[atlas.kind].get(slot)
        holders[atlas.kind].delete(slot)
        letGoTexture(texture, registered)
        growth.release(atlas.kind, slot)
        for (const seat of held?.keys() ?? []) seat.hooks.onDisposed?.(atlas.kind, texture, slot)
      })
  disposed.clear()
}

/**
 * The seats holding each slot, each with the source it drew it from: a slot taken (`take`) or
 * appended (`append`) is held, given back once no seat holds it (`release`), its source handed to a
 * holder where it was the leaving seat's (`handOver`); a texture disposed gives its slots back
 * whoever holds them (`dropDisposed`). A texture held by the pages of another device or encoding
 * too is said to the seat once (`heldApart`).
 */
function slotHolders(parts: Parts, seats: ReadonlySet<Seat>, registered: Registered) {
  const { atlasOf, growth } = parts
  const holders: SlotsHeld = { color: new Map(), data: new Map() }
  function hold(seat: Seat, kind: Kind, slot: number, source: Source) {
    let held = holders[kind].get(slot)
    if (!held) holders[kind].set(slot, (held = new Map()))
    const first = held.size === 0
    held.set(seat, source)
    const texture = atlasOf(kind).textures[slot].texture
    if (!texture) return
    if (first) holdsTexture(texture, registered)
    const apart = heldApart(texture, registered)
    if (apart) seat.hooks.onHeldApart?.(texture, apart)
  }
  function release(seat: Seat, kind: Kind, slot: number) {
    const held = holders[kind].get(slot),
      source = held?.get(seat)
    if (!held || !source || !held.delete(seat)) return false
    const entry = atlasOf(kind).textures[slot]
    if (held.size) {
      if (entry.source === source) handOver(parts, kind, slot, held)
      return false
    }
    holders[kind].delete(slot)
    letGoTexture(entry.texture, registered)
    growth.release(kind, slot)
    return true
  }
  return {
    hold,
    release,
    /** The live slot of `kind` that gives the tiles `entry` asks, taken by `seat`. */
    take(seat: Seat, kind: Kind, entry: TileTexture) {
      const slot = atlasOf(kind).textures.findIndex((held, at) => at > 0 && sameTiles(held, entry))
      if (slot < 0) return undefined
      hold(seat, kind, slot, entry.source)
      return slot
    },
    /** `entry` appended for `seat` (`createTileGrowth`): every other seat binds the tables anew. */
    append(seat: Seat, kind: Kind, entry: TileTexture) {
      const slot = growth.append(kind, entry)
      hold(seat, kind, slot, entry.source)
      for (const other of seats) if (other !== seat) other.hooks.onTablesMoved?.()
      return slot
    },
    /** Every slot of `seat` let go; the last seat's all let go at once, nothing given back slot by
     *  slot: the pages go with it. */
    leave(seat: Seat, last: boolean) {
      for (const kind of ['color', 'data'] as const)
        for (const [slot, held] of [...holders[kind]])
          if (last) letGoTexture(atlasOf(kind).textures[slot].texture, registered)
          else if (held.has(seat)) release(seat, kind, slot)
    },
    /** Every slot of a texture disposed given back, whoever holds it: each holder told. */
    dropDisposed: (disposed: Set<Texture>) => dropDisposed(parts, holders, registered, disposed),
  }
}

/**
 * THE TEXTURE PAGES OF A DEVICE, ONE SET FOR EVERY WORLD ON IT, as the reference keeps one virtual
 * texture system for every scene of a process: the atlases — their lane pools, page tables and
 * places' words —, the sources of the texels — the host pictures' working textures, the cooked
 * levels held —, the journal of the texture records, the headers, the clock the places are stamped
 * at and the residency bias. A texture worn in two worlds is one slot: its tail pinned once, each
 * tile copied once, read by both. What is a world's own sits on it as a seat (`seatOn`): its image
 * feedback, the requests read from it, its pump, its counters and its bindings.
 *
 * A slot is held by the seats that took it, each with the source it drew it from, and given back
 * once none does (`slotHolders`): a world letting go keeps it for the others, a cooked chain then
 * read through another world's cache. The residency ends with its last seat. What it makes is the
 * device's (`../../../gpu/core/sessionHandle.ts`, `sharedGpuDevice`), so no session's end destroys
 * what another reads. A texture disposed (`Texture.dispose`) gives its slots back at the next image
 * of any seat.
 */
export function createTileResidency(options: TileStreamerOptions) {
  const seats = new Set<Seat>()
  const parts = openParts(options, seats)
  const { color, data, atlases, sources, follow, colorChanged } = parts
  /** The texture records disposed since the last image of any seat. */
  const disposals = textureDisposals.open()
  const residency = joined({
    ...{ device: options.device, encoding: options.encoding, color, data, atlases, sources },
    ...{ tally: parts.tally, stamp: parts.stamp, flushAll: follow.flushAll, colorChanged },
    bias: createResidencyBias(atlases),
    coverageOf: mergedCoverage(seats),
    /** How many seats it holds. */
    get seats() {
      return seats.size
    },
    /** Pins every queue: what the image shows before any tile is requested. */
    prepare: follow.prepare,
    stack: parts.growth.stack,
    resize: parts.growth.resize,
    /** Follows the texture records' writes once for every seat (`createSamplingFollow`): the colour
     *  that moved told to each, a filter rule switched kept for each until it asks. */
    followSampling(seat: Seat) {
      if (disposals.size) slots.dropDisposed(disposals)
      const found = follow.followHeaders(false, sources)
      if (found & HEADERS_WRITTEN) {
        follow.flushAll()
        colorChanged()
        if (found & HEADERS_SWITCHED) for (const each of seats) each.switched = true
      }
      const switched = seat.switched
      seat.switched = false
      return switched
    },
    /** `seat` sits on the residency, holding the slots its catalogue opened it with. */
    join(seat: Seat, opened = false) {
      seats.add(seat)
      if (opened)
        for (const atlas of atlases)
          atlas.textures.forEach((texture, slot) => {
            if (slot > 0 && texture.texture) slots.hold(seat, atlas.kind, slot, texture.source)
          })
    },
    take: (seat: Seat, kind: Kind, entry: TileTexture) => slots.take(seated(seat), kind, entry),
    append: (seat: Seat, kind: Kind, entry: TileTexture) => slots.append(seated(seat), kind, entry),
    /** `seat` lets slot `slot` of `kind` go: given back once no seat holds it. True when given back. */
    release: (seat: Seat, kind: Kind, slot: number) => slots.release(seat, kind, slot),
    /** `seat` leaves: every slot it alone held given back, the residency ended with its last
     *  seat. True once ended. */
    leave(seat: Seat) {
      if (!seats.has(seat)) return false
      const last = seats.size === 1
      slots.leave(seat, last)
      seats.delete(seat)
      if (last) residency.end()
      return last
    },
    /** The pages end: no seat sits on them any more, or the first never could
     *  (`createWebgpuTileStreamer`). */
    end() {
      closeResidency(residency)
      textureJournals.close(follow.journal)
      textureDisposals.close(disposals)
      sources.destroy()
      color.destroy()
      data.destroy()
    },
  })
  const slots = slotHolders(parts, seats, residency)
  /** `seat`, which must sit on the pages to take a slot: one that left — its session closed while
   *  an append awaited — would hold it for good, or append to pages already ended. */
  const seated = (seat: Seat) => {
    if (!seats.has(seat)) throw new DOMException('the seat left the texture pages', 'AbortError')
    return seat
  }
  return residency
}

export type TileResidency = ReturnType<typeof createTileResidency>
