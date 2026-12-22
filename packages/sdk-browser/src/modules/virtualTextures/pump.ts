import type { FrameClock } from '../../geometry/integration/frameBudget.ts'
import type { WebgpuTileAtlas } from '../../materials/virtual/atlas/atlasTypes.ts'
import type { createTileSources } from '../../materials/virtual/sources/sources.ts'
import type { createTileRequests, TileRequest } from './requests.ts'
import type { TileCounters } from '../../materials/virtual/counters.ts'
import type { TileTexture } from '../../materials/virtual/tileTexture.ts'
import type { createResidencyBias } from '../../materials/virtual/residencyBias.ts'

/** What a tile pass reads: the streamer's parts (`../../materials/virtual/streamer/streamer.ts`). */
type PumpParts = {
  device: GPUDevice
  clock: FrameClock
  budgetMs: number
  budgetBytes: number
  color: WebgpuTileAtlas
  sources: ReturnType<typeof createTileSources>
  requests: ReturnType<typeof createTileRequests>
  counters: TileCounters
  /** The counts every seat shares (`TileResidency.tally`): the tiles served go there. */
  tally: TileCounters
  /** The textures' residency bias, followed once a bounded pass: a barrier reads the bias it found. */
  residency: Pick<ReturnType<typeof createResidencyBias>, 'follow'>
  flushAll: () => void
  onFailure: (phase: string, error: unknown) => void
  /** Said once by a pass that landed a colour tile. */
  onColorChanged: () => void
  /** The seat whose passes these are, on pages several sessions read (`../../materials/virtual/streamer/residency.ts`):
   *  its feedback frames are its own clock. */
  seat?: object
}

/** The most tiles a pass lands, whatever their format: a fixed count a frame, the byte and the
 *  millisecond budgets being the host's ceilings above it. */
const MAX_TILES_PER_PASS = 32

/** Whether the tile `key` is at the coarsest tile level of its texture, the last below its tail: the level an imprint reads before the finer tiles come. */
const atCoarsestLevel = (atlas: TileRequest['atlas'], key: TileRequest['key']) =>
  key.level >= atlas.textures[key.slot].layout.tail - 1

/** What the source says of a request; a source that fails serves nothing and is no longer waited for: the coarse level holds, and the view is not kept from being still
 *  (nor an object from its imprints, `texturesPending`) by a tile that will not come. */
function serveOrRefuse(
  p: PumpParts,
  request: TileRequest,
  at: number,
  open: () => GPUCommandEncoder,
): ReturnType<PumpParts['sources']['serve']> {
  try {
    return p.sources.serve(request.atlas, request.key, at, open, p.seat)
  } catch (error) {
    p.onFailure('texture-tile-failed', error)
    return 'refused'
  }
}

/** Requests `from` to `to` of `list` are pending: those not resident (a resident tile is pending for no one). */
function leavePending(
  counters: PumpParts['counters'],
  list: readonly TileRequest[],
  from: number,
  to: number,
) {
  for (let left = from; left < to; left++) {
    const { atlas, key } = list[left]
    if (!atlas.resides(key)) counters.leave(atlas.kind, key.slot, atCoarsestLevel(atlas, key))
  }
}

/**
 * The tiles a pass left waiting for their bytes, asked again beside the next pass's feedback (`requests.ask`) until they land or are refused: a
 * read launched for a tile the sparse feedback named once lands within its latency, where waiting for the feedback to name it again took a round
 * of the speaking pixels — 200 images on a still view of long-district —, each such tile landing late restarting the verification of a view that
 * would else hold. So are the asks a pass stopped on its budget before (`keepLeft`), as the feedback's own remainder is deferred: a re-ask
 * dropped there was asked by nothing. The records are kept from pass to pass; what the asks cannot take (`TILES_ASKED`) waits for the feedback,
 * as before.
 */
function createWaitingTiles() {
  const kept: { atlas: TileRequest['atlas']; key: TileRequest['key'] }[] = []
  let count = 0
  const keep = (atlas: TileRequest['atlas'], key: TileRequest['key']) => {
    if (count === kept.length) kept.push({ atlas, key: { slot: 0, level: 0, tx: 0, ty: 0 } })
    const held = kept[count++]!
    held.atlas = atlas
    held.key.slot = key.slot
    held.key.level = key.level
    held.key.tx = key.tx
    held.key.ty = key.ty
  }
  return {
    keep,
    /** Requests `from` to `to` of `list`, those the pass did not reach: one that resides by then is passed over (`serve`). */
    keepLeft(list: readonly TileRequest[], from: number, to: number) {
      for (let left = from; left < to; left++) keep(list[left]!.atlas, list[left]!.key)
    },
    /** Each kept tile asked for the next pass, while the asks take one; none kept after. */
    ask(requests: Pick<PumpParts['requests'], 'ask'>) {
      for (let i = 0; i < count && requests.ask(kept[i]!.atlas, kept[i]!.key); i++);
      count = 0
    },
  }
}

/**
 * What closes a pass: its copies submitted on the session's own queue — what it holds back goes ahead (`armQueue`) —, the sources' pass ended,
 * the tables flushed, what the list did not reach from `index` offered to the next pass, and the counts. A quiet pass is one that heard a
 * feedback — its list came from a feedback newer than `heardAt`, the last one heard, whose frame it returns — or that waits for none, and served
 * nothing, left nothing pending: one that heard none while one is on its way back says nothing of the image, and a readback a few images late
 * would else let the verification end before the images it waits for are heard (`verifyImages`).
 */
function closePass(
  p: PumpParts,
  encoder: GPUCommandEncoder | undefined,
  at: number,
  index: number,
  served: number,
  bytes: number,
  heardAt: number,
) {
  const { requests, counters } = p
  if (encoder) p.device.queue.submit([encoder.finish()])
  p.sources.endPass(undefined, at, p.seat)
  p.flushAll()
  requests.defer(index)
  p.tally.served += served
  const heard = at !== heardAt || !requests.awaiting
  counters.quiet = served || counters.pending ? 0 : counters.quiet + (heard ? 1 : 0)
  counters.sinceLanded = served ? 0 : counters.sinceLanded + (heard ? 1 : 0)
  counters.deferred = requests.deferred
  counters.bytesLastFrame = bytes
  return at
}

/** Whether serving `key` changed the page table of `atlas`, `evicted` its evictions before: a place given up or taken, whether
 *  or not the write after it landed. Counted on its texture (`TileTexture.landed`). */
function countLanded(atlas: TileRequest['atlas'], key: TileRequest['key'], evicted: number) {
  if (atlas.evictions === evicted && !atlas.resides(key)) return false
  const texture: TileTexture = atlas.textures[key.slot]!
  texture.landed = (texture.landed ?? 0) + 1
  return true
}

/**
 * One pass: requested tiles — the feedback's in weight order, then those asked beside it
 * (`requests.ts`, `ask`) —, served until the tile count, the byte or the millisecond budget (the
 * pass's stage on the session's clock, capped by the host's ceiling) is spent; `unbounded` lifts
 * all three. They are read after each copy, the clock once: the first always lands, the one that
 * crosses a budget overshoots it — the peak says by how much. Returns what was served and what is
 * pending — waiting for its bytes, or deferred to the next pass; a pool refusal is neither — nothing will
 * come, the coarse level holds — and is counted.
 */
export const createTilePump = (p: PumpParts) => {
  const waiting = createWaitingTiles()
  let heardAt = 0
  return (frame: number, unbounded = false) => {
    const { clock, requests, counters } = p
    // The pass is timed on its clock's cost clock, apart from the one that admits its pieces: a
    // session on a fixed time step stands that one (`sessionFrameBudget`), which would time it 0.
    const startedAt = clock.cost()
    clock.stage(p.budgetMs)
    if (!unbounded) p.residency.follow(requests.coverageOf)
    const wanted = requests.take(frame),
      pass = startPass(p, requests.frame, unbounded)
    counters.worked = wanted.to > wanted.from || requests.askedCount > 0
    counters.clearMissing()
    /** Requests `from` to `to` of `list` served while the budgets allow; those they left are pending too (`leave`): offered again next
     *  image, they keep the view drawing. Returns the first one left. */
    const serveFrom = (list: readonly TileRequest[], from: number, to: number) => {
      let at = from
      for (; at < to && !pass.stop; at++) serveRequest(p, pass, waiting, list[at])
      leavePending(counters, list, at, to)
      return at
    }
    // What the image shows first; then what a switch to come waits on, asked again next image.
    const index = serveFrom(wanted.list, wanted.from, wanted.to)
    const reached = serveFrom(requests.asked, 0, requests.askedCount)
    waiting.keepLeft(requests.asked, reached, requests.askedCount)
    requests.clearAsked()
    waiting.ask(requests)
    heardAt = closePass(p, pass.encoder, pass.at, index, pass.served, pass.bytes, heardAt)
    // What follows the landed colour tiles is the pass's cost too: timed before the clock stops.
    if (pass.colorLanded) p.onColorChanged()
    counters.pass(clock.cost() - startedAt, unbounded)
    clock.pause()
    return { served: pass.served, pending: counters.pending }
  }
}

/** One pass of the pump as it serves (`createTilePump`): the frame its list came from (`at`), no
 *  budget where `unbounded`; the tiles and bytes it served, whether a budget stopped it, whether a
 *  colour tile landed, and its encoder, opened by its first copy (`open`). */
interface Pass {
  readonly at: number
  readonly unbounded: boolean
  readonly open: () => GPUCommandEncoder
  served: number
  bytes: number
  stop: boolean
  colorLanded: boolean
  encoder: GPUCommandEncoder | undefined
}

/** A pass of `p` over the list of frame `at`, nothing served yet. */
function startPass(p: PumpParts, at: number, unbounded: boolean): Pass {
  const pass: Pass = {
    at,
    unbounded,
    open: () =>
      (pass.encoder ??= p.device.createCommandEncoder({ label: 'Trillion3D texture tiles' })),
    served: 0,
    bytes: 0,
    stop: false,
    colorLanded: false,
    encoder: undefined,
  }
  return pass
}

/** One request of `pass` served, unless it resides: counted, the budgets read after it; one
 *  waiting for its bytes kept in `waiting`. */
function serveRequest(
  p: PumpParts,
  pass: Pass,
  waiting: ReturnType<typeof createWaitingTiles>,
  request: TileRequest,
) {
  const { atlas, key } = request
  if (atlas.resides(key)) return
  const evicted = atlas.evictions
  const verdict = serveOrRefuse(p, request, pass.at, pass.open)
  // The colour that follows a change of its page table is told all the same.
  if (countLanded(atlas, key, evicted) && atlas === p.color) pass.colorLanded = true
  if (verdict === 'waiting') {
    p.counters.leave(atlas.kind, key.slot, atCoarsestLevel(atlas, key))
    waiting.keep(atlas, key)
  } else if (verdict === 'served') {
    pass.served++
    pass.bytes += request.atlas.poolOf(request.key.slot).tileBytes
    p.clock.spend()
    pass.stop =
      !pass.unbounded &&
      (pass.served >= MAX_TILES_PER_PASS || pass.bytes >= p.budgetBytes || !p.clock.admits())
  }
}
