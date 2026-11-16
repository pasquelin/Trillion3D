import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import { createWebgpuTileFeedback } from '../feedback.ts'
import {
  createTilePublish,
  createTileRequests,
  createTilePump,
} from '../../../modules/virtualTextures/engine.ts'
import { createTileCounters } from '../counters.ts'
import { sharedGpuDevice } from '../../../gpu/core/sessionHandle.ts'
import type { TileTexture } from '../tileTexture.ts'
import type { AtlasLanes } from '../../texture/blockFormats.ts'
import { createWarmth, type TileStreamerOptions } from './streamerParts.ts'
import { createTileResidency, type Seat, type SeatHooks, type TileResidency } from './residency.ts'

/** What a seat is opened with: the session's handle, its budgets and clock, its world's word on
 *  its streaming, and its hooks. */
export type SeatOptions = Pick<
  TileStreamerOptions,
  'device' | 'budgetBytes' | 'budgetMs' | 'clock' | 'streams'
> &
  SeatHooks

/** What a pass of a seat whose world streams nothing serves: nothing, nothing left pending. */
const RESTING: { readonly served: number; readonly pending: number } = Object.freeze({
  served: 0,
  pending: 0,
})

/** The seat's own parts its streaming reads (`seatParts`). */
type StreamedParts = {
  feedback: ReturnType<typeof createWebgpuTileFeedback>
  counters: ReturnType<typeof createTileCounters>
  requests: ReturnType<typeof createTileRequests>
  seat: Seat
}

/**
 * The seat's streaming under its world's word (`SeatOptions.streams`, the virtual textures module's):
 * its passes (`createTilePump`), which serve nothing while it streams nothing, and its warm-up asks,
 * which ask nothing then and answer warm — what the pages hold is all the image will show —; and its
 * rest, the module's stop: the list its passes serve, the tiles asked beside it, the copies of the
 * feedback heard, what its last pass left pending and the working textures it asked let go, its
 * passes made anew as a seat's first, the pages and what they hold kept. The rest answers whether
 * it held some.
 */
function seatStreaming(residency: TileResidency, options: SeatOptions, parts: StreamedParts) {
  const { color, data, sources } = residency
  const { feedback, counters, requests, seat } = parts
  const streams = options.streams ?? (() => true)
  const passOf = () =>
    createTilePump({
      ...options,
      color,
      sources,
      requests,
      counters,
      tally: residency.tally,
      residency: { follow: () => residency.bias.follow(residency.coverageOf) },
      flushAll: residency.flushAll,
      // A tile landed in the pages every seat reads: each is told.
      onColorChanged: residency.colorChanged,
      seat,
    })
  let pass = passOf()
  const warmth = createWarmth(color, data, requests)
  return {
    pump: (frame: number, unbounded = false) => (streams() ? pass(frame, unbounded) : RESTING),
    warm: (kind: 'color' | 'data', slot: number, pixels: number, frame: number) =>
      !streams() || warmth(kind, slot, pixels, frame),
    rest() {
      // The working textures it asked for host tiles, which only a pass's end let go.
      const forgot = sources.forget(seat)
      const held =
        forgot || counters.pending > 0 || requests.deferred > 0 || requests.askedCount > 0
      requests.reset()
      requests.clearAsked()
      feedback.take()
      counters.clearMissing()
      counters.deferred = 0
      pass = passOf()
      return held
    },
  }
}

/** The seat's own parts on its handle, the seat joined to `residency`: its feedback counting every
 *  rank of the tables, its counters, the requests read from the feedback, its publish, the seat the
 *  residency keeps, and its streaming (`seatStreaming`). */
function seatParts(residency: TileResidency, options: SeatOptions, opened: boolean) {
  const { device } = options
  const { color, data, atlases } = residency
  const feedback = createWebgpuTileFeedback(device, color.pages.entries + data.pages.entries)
  // The seat's own counters — what its views asked, left pending, deferred —, plain data fields:
  // the counts every seat shares (the working textures built and their bytes, the tiles served) are
  // the residency's tally, written and read there (`TileResidency.tally`).
  const counters = createTileCounters()
  const requests = createTileRequests({ feedback, color, data, counters })
  const published = createTilePublish(device, feedback, atlases, residency.stamp)
  const seat: Seat = {
    hooks: options,
    grow: (ranks) => feedback.grow(ranks),
    reset: requests.reset,
    coverageOf: requests.coverageOf,
    switched: false,
  }
  residency.join(seat, opened)
  const streaming = seatStreaming(residency, options, { feedback, counters, requests, seat })
  return { feedback, counters, published, seat, streaming }
}

/**
 * A session's seat on the texture pages of its device (`residency.ts`): its own image feedback —
 * its views' pixels and phase —, the requests read from it, its publish, its pump under its own
 * budgets and clock, its warm-up asks and its counters, all on its handle, beside the atlases and
 * sources every seat reads. The streamer of a session, as the frame reads it.
 *
 * Tile streamer: what the image asked becomes resident, under a per-image budget of 32 tiles and
 * of bytes AND milliseconds, most urgent tile first. Image-feedback counters name the tiles; the streamer
 * skips those that reside, reads the cooked levels of the others and copies them as soon as
 * their bytes are there, taking the places the GPU's queue gives up when the pool is full: the
 * places no pixel read of late (`../../../modules/virtualTextures/publish.ts`). A tile one seat landed is resident for every
 * seat: each is told its colour moved (`SeatHooks.onColorChanged`).
 *
 * Both budgets are fixed by the host, never read off the machine. The millisecond one is what
 * keeps a cold traversal from stalling the frame: a pass stops copying once it has spent it, the
 * remainder is deferred to the next pass — shown meanwhile by its finest resident ancestor level —
 * and the worst pass of the session is published (`textureUploadPeakMs`), since a stutter is a
 * peak, never a median.
 *
 * Nothing waits here: a tile whose level is still being read comes back on the next feedback. Only
 * the barrier (`flush`) asks for convergence: every pixel speaks, the budgets are lifted, the loop
 * replays until no requested tile is missing.
 */
export function seatOn(residency: TileResidency, options: SeatOptions, opened = false) {
  const { color, data, sources, atlases } = residency
  const { feedback, counters, published, seat, streaming } = seatParts(residency, options, opened)
  let left = false
  return joined({
    color,
    data,
    feedback,
    counters,
    sources,
    /** The residency the seat sits on, and the seat. */
    residency,
    seat,
    /** Pins every queue: what the image shows before any tile is requested. */
    prepare: residency.prepare,
    pump: streaming.pump,
    /** The world's virtual textures module stopped: what the seat asked and heard let go
     *  (`seatStreaming`); whether it held some. */
    rest: streaming.rest,
    /** Follows the texture records' writes (`TileResidency.followSampling`): true when a filter
     *  rule switched since this seat last asked. */
    followSampling: () => residency.followSampling(seat),
    warm: streaming.warm,
    /** An image's feedback leaves with it (`../../../modules/virtualTextures/publish.ts`). */
    publishRequests: published.publish,
    /** The slot of `kind` that already gives the tiles `entry` asks, taken: none when none does. */
    take: (kind: 'color' | 'data', entry: TileTexture) => residency.take(seat, kind, entry),
    /** Appends a texture to an atlas whose lane was sized for its tail (`resize`); its slot. */
    append: (kind: 'color' | 'data', entry: TileTexture) => residency.append(seat, kind, entry),
    /** The seat lets the slot go: given back once no seat holds it. */
    release: (kind: 'color' | 'data', slot: number) => void residency.release(seat, kind, slot),
    stack: residency.stack,
    /** Lane pools whose layers change are replaced, tiles kept; returns the evicted tiles. */
    resize: (layers: AtlasLanes) => residency.resize(layers),
    metrics: () => counters.metrics(atlases, sources, residency.encoding.name, residency.tally),
    /** True while a level is read or a working texture built: a missing tile can still come. */
    get reading() {
      return sources.reading
    },
    /** Held when feedback, level reads and the working textures asked have all landed. */
    settled: () => Promise.all([feedback.settled(), sources.settled()]).then(() => undefined),
    /** The seat leaves, once: its own parts and the working textures it asked destroyed, the slots
     *  no other seat holds given back, the residency ended with its last seat. */
    destroy() {
      if (left) return
      left = true
      published.destroy()
      feedback.destroy()
      sources.forget(seat)
      residency.leave(seat)
    },
  })
}

/** A streamer of its own: a residency no other session sits on, opened with the catalogue of
 *  `options`, and its one seat (`seatOn`). The residency's pages are made on the device behind the
 *  handle, the seat's parts on the handle; a seat the handle refuses — its session closed while it
 *  opened — leaves no page behind. */
export function createWebgpuTileStreamer(options: TileStreamerOptions) {
  const residency = createTileResidency({ ...options, device: sharedGpuDevice(options.device) })
  try {
    return seatOn(residency, options, true)
  } catch (error) {
    residency.end()
    throw error
  }
}
export type WebgpuTileStreamer = ReturnType<typeof createWebgpuTileStreamer>
