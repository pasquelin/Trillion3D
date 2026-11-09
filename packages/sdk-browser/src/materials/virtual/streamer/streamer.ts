import { createWebgpuTileFeedback } from '../feedback.ts'
import { createTilePublish } from '../publish.ts'
import { createTileCounters } from '../counters.ts'
import { createTileRequests } from '../requests.ts'
import { createTilePump } from '../pump.ts'
import { sharedGpuDevice } from '../../../gpu/core/sessionHandle.ts'
import type { TileTexture } from '../tileTexture.ts'
import type { AtlasLanes } from '../../texture/blockFormats.ts'
import { createWarmth, type TileStreamerOptions } from './streamerParts.ts'
import { createTileResidency, type Seat, type SeatHooks, type TileResidency } from './residency.ts'

/** What a seat is opened with: the session's handle, its budgets and clock, and its hooks. */
export type SeatOptions = Pick<
  TileStreamerOptions,
  'device' | 'budgetBytes' | 'budgetMs' | 'clock'
> &
  SeatHooks

/** The counts every seat reads alike: the working textures built and their bytes, and the tiles
 *  served into the pages — what landed, whichever seat's pass landed it, is what a view's cards
 *  and light follow (`../../../lighting/surfaceCache/frame.ts`, `cardsChanged`). */
const SHARED_COUNTS = ['uploadedBytes', 'scratches', 'served'] as const

/** The seat's counters: its passes' own — what its views asked, left pending, deferred —, and the
 *  residency's tally of the counts every seat shares (`SHARED_COUNTS`). */
function seatCounters(residency: TileResidency) {
  const counters = createTileCounters()
  const { tally } = residency
  for (const name of SHARED_COUNTS)
    Object.defineProperty(counters, name, {
      get: () => tally[name],
      set: (value: number) => (tally[name] = value),
    })
  return counters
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
 * places no pixel read of late (`../publish.ts`). A tile one seat landed is resident for every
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
  const { device } = options
  const { color, data, sources, atlases } = residency
  const feedback = createWebgpuTileFeedback(device, color.pages.entries + data.pages.entries)
  const counters = seatCounters(residency)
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
  let left = false
  const pump = createTilePump({
    ...options,
    color,
    sources,
    requests,
    counters,
    residency: { follow: () => residency.bias.follow(residency.coverageOf) },
    flushAll: residency.flushAll,
    // A tile landed in the pages every seat reads: each is told.
    onColorChanged: residency.colorChanged,
    seat,
  })
  return {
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
    pump,
    /** Follows the texture records' writes (`TileResidency.followSampling`): true when a filter
     *  rule switched since this seat last asked. */
    followSampling: () => residency.followSampling(seat),
    warm: createWarmth(color, data, requests),
    /** An image's feedback leaves with it (`../publish.ts`). */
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
    metrics: () => counters.metrics(atlases, sources, residency.encoding.name),
    /** True while a level is read or a working texture built: a missing tile can still come. */
    get reading() {
      return sources.reading
    },
    /** Held when feedback, level reads and the working textures asked have all landed. */
    settled: () => Promise.all([feedback.settled(), sources.settled()]).then(() => undefined),
    /** The seat leaves, once: its own parts destroyed, the slots no other seat holds given back,
     *  the residency ended with its last seat. */
    destroy() {
      if (left) return
      left = true
      published.destroy()
      feedback.destroy()
      residency.leave(seat)
    },
  }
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
