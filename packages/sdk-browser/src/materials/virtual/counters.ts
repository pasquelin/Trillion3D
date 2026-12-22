import type { TextureFrameMetrics } from '../../../../sdk-core/src/texture/metricsContracts.ts'
import type { WebgpuTileAtlas } from './atlas/atlasTypes.ts'
import type { HeldLevels } from '../texture/heldLevels.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * Streamer counters, held flat by the pass and returned under the metrics contract: what image
 * feedback asked, what was served, what is missing. Nothing is estimated — a counter no pass has
 * fed is zero because nothing arrived, and a pool without a level reader publishes its reads as
 * `null`, never as zero. A class: the counts a pass writes are its fields, its reads and writes of
 * a few of them its methods, on its prototype.
 */
class TileCountsHeld {
  uploadedBytes = 0
  served = 0
  /** The places a model's image, live or given back, was copied into where they lie
   *  (`../texture/liveImages.ts`, `writtenImages`): no tile served, but what the surface atlas's
   *  imprints follow as they follow tiles landing (`landed`). */
  refreshed = 0
  /** What the surface atlas's imprints follow of the pages, as it lands
   *  (`../../lighting/surfaceAtlas/landingFollow.ts`): the tiles served, and the places a
   *  model's image was copied into (`refreshed`). */
  landed() {
    return this.served + this.refreshed
  }
  /** The places any host picture was copied into (`./sources/sources.ts`, `refreshHost`): a
   *  model's image, live or given back, and a page's canvas or video, which `refreshed` leaves out. */
  copied = 0
  /** Every write of the atlases' texels a material reads: the tiles served and the places a host
   *  picture was copied into. What a still classic sun's cascades follow, a masked caster's cutout
   *  reading them (`noteShadowMoves`); the imprints follow `landed`. */
  texelsWritten() {
    return this.served + this.copied
  }
  /** The tiles the last pass left pending, waiting for their bytes or deferred to the next pass (`leave`). */
  pending = 0
  /** Those of `pending` at the coarsest tile level of their texture: what the cache's imprints read (`coarseMissing`), and what its light waits for. */
  pendingCoarse = 0
  deferred = 0
  requested = 0
  atLevel = 0
  missingAverage = 0
  bytesLastFrame = 0
  scratches = 0
  /** The passes in a row that served no tile and left none pending. */
  quiet = 0
  /** The heard passes in a row that served no tile, whatever is left pending: what bounds a still view's hearing of every pixel while a tile
   *  stays on its way (`hearsEveryPixel`). */
  sinceLanded = 0
  /** Whether the image's speaking pixels name what is missing and the view waits for the answer: a tile was served or left pending in the last `images` passes (`verifyImages`). */
  verifying(images: number) {
    return this.quiet < images
  }
  /** True when the last pass had tiles to serve. */
  worked = false
  /** The tiles the last pass left pending at the coarsest tile level of their texture, counted by texture, a slot of each atlas: waiting for their bytes, or deferred
   *  to the next pass (`leave`). `pendingCoarse` is their sum. Held flat, grown with the slots met, never made again per pass. */
  missingCoarse = { color: new Uint32Array(0), data: new Uint32Array(0) }
  /** A pass begins: no tile is pending yet. */
  clearMissing() {
    this.missingCoarse.color.fill(0)
    this.missingCoarse.data.fill(0)
    this.pending = 0
    this.pendingCoarse = 0
  }
  /** A tile of texture `slot` of the atlas of `kind` is left pending, `coarse` where it is at the coarsest tile level of its texture: the one place a pending tile is counted. */
  leave(kind: 'color' | 'data', slot: number, coarse: boolean) {
    this.pending++
    if (!coarse) return
    const heldCoarse = (this.missingCoarse[kind] = resized(this.missingCoarse[kind], slot + 1))
    heldCoarse[slot]++
    this.pendingCoarse++
  }
  /** Whether the texture at `slot` of the atlas of `kind` has its coarsest tile level pending: what an imprint captured from a surface that wears it would read short. */
  coarseMissing(kind: 'color' | 'data', slot: number) {
    return this.missingCoarse[kind][slot] > 0
  }
  /** The seat at rest (the virtual textures module off): what its passes said of the last ones set
   *  as a new seat's — nothing pending nor deferred, nothing asked, no pass worked nor timed, no
   *  quiet pass heard, so a start verifies again what its pixels name —; the totals and the
   *  session's worst pass kept. */
  rest() {
    this.clearMissing()
    this.deferred = 0
    this.requested = this.atLevel = this.missingAverage = this.bytesLastFrame = 0
    this.quiet = this.sinceLanded = 0
    this.worked = false
    this.lastMs = null
  }
  /** What the last pass cost, on the one clock its budget is read on — the `tilesPumpMs` CPU
   *  step files it, never a second bracket — and the worst bounded pass of the session. Both are
   *  `null` for a barrier pass: it lifts the budget and is not a frame's cost. */
  lastMs: number | null = null
  peakMs: number | null = null
  pass(ms: number, unbounded: boolean) {
    this.lastMs = unbounded ? null : ms
    if (!unbounded && ms > (this.peakMs ?? -1)) this.peakMs = ms
  }
  /** What `metrics` writes into: one record, the same at each read, so a read makes none. */
  readonly read = noTileMetrics()
  /** The metrics of these counts, those every seat shares read from `shared` where a seat's are
   *  its residency's tally. */
  metrics(
    atlases: readonly WebgpuTileAtlas[],
    reads: { levels?: Pick<HeldLevels, 'inFlight' | 'fetched' | 'bytes'>; liveBytes: number },
    family: string,
    shared?: { readonly served: number; readonly scratches: number },
  ) {
    return tileMetrics(this, shared ?? this, atlases, reads, family, this.read)
  }
}

/** A record of a streamer's metrics with nothing read yet, every field laid at once. */
const noTileMetrics = () =>
  ({
    texturePoolBytes: 0,
    texturePoolFormat: '',
    texturePoolLayers: 0,
    textureTilesResident: 0,
    textureResidentBytes: 0,
    textureTilesRequested: 0,
    textureTilesAtLevel: 0,
    textureMissingLevels: 0,
    textureTilesPending: 0,
    textureTilesDeferred: 0,
    textureTilesServed: 0,
    textureTilesEvicted: 0,
    textureTilesRefused: 0,
    textureBytesLastFrame: 0,
    textureUploadMs: null as number | null,
    textureUploadPeakMs: null as number | null,
    textureLevelReads: null as number | null,
    textureLevelsDecoded: null as number | null,
    textureLevelCacheBytes: null as number | null,
    textureScratchBuilds: 0,
    textureLiveBytes: 0,
  }) satisfies TextureFrameMetrics

/** The counters of a streamer, none fed yet. */
export function createTileCounters() {
  return new TileCountsHeld()
}

/** The counters a pass fed, read by the metrics. */
interface FedCounters {
  requested: number
  atLevel: number
  missingAverage: number
  pending: number
  deferred: number
  served: number
  bytesLastFrame: number
  worked: boolean
  lastMs: number | null
  peakMs: number | null
  scratches: number
}

/** What `tileTotals` writes into, read at once by `tileMetrics`. */
const totals = { bytes: 0, layers: 0, resident: 0, residentBytes: 0, evicted: 0, refused: 0 }

/** The totals of the atlases' pools, in one walk: one per total would be six walks and their
 *  closures, each frame. An atlas's pools are summed apart, then the atlases. Written into one
 *  record (`totals`). */
function tileTotals(atlases: readonly WebgpuTileAtlas[]) {
  let bytes = 0,
    layers = 0,
    resident = 0,
    residentBytes = 0,
    evicted = 0,
    refused = 0
  for (let a = 0; a < atlases.length; a++) {
    const atlas = atlases[a]!,
      { pools } = atlas
    let ownBytes = 0,
      ownLayers = 0,
      ownResident = 0,
      ownResidentBytes = 0
    for (let p = 0; p < pools.length; p++) {
      const pool = pools[p]!
      ownBytes += pool.bytes
      ownLayers += pool.layers
      ownResident += pool.resident
      ownResidentBytes += pool.residentBytes
    }
    bytes += ownBytes
    layers += ownLayers
    resident += ownResident
    residentBytes += ownResidentBytes
    evicted += atlas.evictions
    refused += atlas.refused
  }
  totals.bytes = bytes
  totals.layers = layers
  totals.resident = resident
  totals.residentBytes = residentBytes
  totals.evicted = evicted
  totals.refused = refused
  return totals
}

function tileMetrics(
  counters: FedCounters,
  shared: { readonly served: number; readonly scratches: number },
  atlases: readonly WebgpuTileAtlas[],
  {
    levels,
    liveBytes,
  }: { levels?: Pick<HeldLevels, 'inFlight' | 'fetched' | 'bytes'>; liveBytes: number },
  family: string,
  into: ReturnType<typeof noTileMetrics>,
) {
  const sums = tileTotals(atlases)
  into.texturePoolBytes = sums.bytes
  into.texturePoolFormat = family
  into.texturePoolLayers = sums.layers
  into.textureTilesResident = sums.resident
  into.textureResidentBytes = sums.residentBytes
  into.textureTilesRequested = counters.requested
  into.textureTilesAtLevel = counters.atLevel
  into.textureMissingLevels = counters.missingAverage
  into.textureTilesPending = counters.pending
  into.textureTilesDeferred = counters.deferred
  into.textureTilesServed = shared.served
  into.textureTilesEvicted = sums.evicted
  into.textureTilesRefused = sums.refused
  into.textureBytesLastFrame = counters.bytesLastFrame
  into.textureUploadMs = counters.worked ? counters.lastMs : null
  into.textureUploadPeakMs = counters.peakMs
  into.textureLevelReads = levels ? levels.inFlight : null
  into.textureLevelsDecoded = levels ? levels.fetched : null
  into.textureLevelCacheBytes = levels ? levels.bytes : null
  into.textureScratchBuilds = shared.scratches
  into.textureLiveBytes = liveBytes
  return into
}

export type TileCounters = ReturnType<typeof createTileCounters>
