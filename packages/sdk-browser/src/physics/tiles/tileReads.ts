import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { SharedShapes } from '../sharedShapes.ts'
import type { TileShape } from './tilePlace.ts'

/** Tile reads in flight at once.
 *  @internal */
export const TILE_FETCHES = 32
/** The tile bytes one update starts reading at most: each tile lands as a restore in the worker's
 *  next step, whose cost follows its bytes. A budget in bytes, not in tiles: two tiles an update
 *  held a city's 2 200 small tiles (~3 KB each) a thousand frames; 128 KiB lets forty of them in at
 *  once, and a tile larger than the budget still starts, alone.
 *  @internal */
export const TILE_UPDATE_BYTES = 128 * 1024

/**
 * The reads of the tiles an update lets in (`tileSchedule.ts`), nearest first within the caps —
 * `TILE_FETCHES` in flight, `TILE_UPDATE_BYTES` an update, one at least —, each by the engine's one read policy: a tile restored
 * as its bytes land if the update then current still lets it in (`restored`), else dropped, and
 * handed to `landed`. A tile still wanted is asked again at the next update, but for a 4xx; a
 * failure is reported by the registry, once, or to `failed`.
 */
export function createTileReads(
  shapes: SharedShapes,
  landed: (shape: TileShape) => void,
  failed: (error: EngineError) => void,
) {
  let fetching = 0,
    pass = 0
  /** Whether the update then current lets tile `shape` in. */
  const admitted = (shape: TileShape) => shape.kept === pass
  const read = (shape: TileShape) => {
    fetching++
    void shapes
      .restored(shape, admitted)
      .then((restored) => restored && landed(shape))
      .catch((error) => failed(error as EngineError))
      .finally(() => fetching--)
  }
  /** Reads the nearest of `tiles` — nearest first — update `now` lets in and that are neither
   *  restored nor on their way, while their bytes fit `TILE_UPDATE_BYTES`: the first always. */
  return (tiles: readonly TileShape[], now: number) => {
    pass = now
    let room = TILE_UPDATE_BYTES,
      started = 0
    for (let i = 0; i < tiles.length && fetching < TILE_FETCHES; i++) {
      const shape = tiles[i]
      if (shape.kept !== pass || shape.handle >= 0 || shape.read) continue
      if (started && shape.bytes > room) break
      room -= shape.bytes
      started++
      read(shape)
    }
  }
}
