/**
 * THE ONE READ OF A HELD LEVEL: the cooked levels and block tile records a session cuts its tiles
 * from, read through its level reader and held among the page cache's entries under the reader's
 * cook (`TextureLevelReader.store`, `geometry/streaming/pageCache.ts`), within its one budget, the least
 * recently read leaving first. That is the chain's only host memory, and it does not depend on
 * the scene.
 *
 * A tile is read alone, its record by one HTTP Range (`levelReader.ts`, `tileRecords.ts`) — as
 * blocks, or decoded to RGBA8 for the lossless lane —, its length checked. A read is asked only
 * when it fits in what eviction can free beside the reads in flight (`PageCache.roomBytes`); one
 * that cannot fit at all is refused, its tile served by its coarse level until room comes back. An
 * in-flight read is never doubled.
 *
 * A read that fails is reported to the asker that launched it, at the first failure of a row and
 * when it is given up. One whose cause may pass — a server error, the network, its quick tries
 * spent (`checked`) — is never given up: its record is asked again by the first frame that wants
 * its tile once its long wait ends. One whose cause would fail again — a missing file (a 404), a
 * refusal (a 403), a record whose bytes are not those it implies (`LevelBytesError`) — is asked
 * again by the next frame that wants its tile, with no wait unless its server asked one
 * (`Retry-After`), `streamingRetryCount` times (a negative count: without end); after the last it
 * is given up, and the record is not asked again. Its tile stays served by its coarse level
 * meanwhile (`geometry/streaming/failures.ts`, the one policy of the page streamer's reads too).
 * The failures live with the reader, one per record asked at most, till the record is read.
 *
 * A read holds its slot — one of `MAX_LEVEL_READS` — while it runs: a server that names a wait
 * (`Retry-After`) is waited out of it, by the failure policy, and a read no pass asks any more
 * (`drop`) is let go — no request after the one in flight (`checked`'s `held`), nothing recorded
 * nor told, its tile asked anew by the next pass that wants it.
 *
 * The reads in flight and the room they hold are the store's, every reader's (`flightOf`): a
 * session drawing the textures of several caches reads them all through its one page cache, within
 * one bound of reads and one room, however many cooks it reads.
 */
import {
  tileLevelBytes,
  type TextureLevel,
  type TextureLevelAddress,
  type TextureLevelReader,
  type TextureLevelRequest,
  type TextureLevelStore,
} from './levelReader.ts'
import { createReadFailures } from '../../geometry/streaming/failures.ts'
import { tileRecord } from './tileRecords.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { TILE_SIZE } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/** Block bytes that are not the whole blocks their dimensions imply: a tile's record answered
 *  short or foreign, or a tail level (`materials/virtual/writeBlocks.ts`). */
export class LevelBytesError extends Error {
  constructor([width, height]: readonly [number, number], bytes: number) {
    super(`TEXTURE_LEVEL_BYTES ${width}x${height}: ${bytes}`)
  }
}
type Size = readonly [width: number, height: number]
/** Hears a read its asker launched that failed. */
export type LevelFailed = (address: TextureLevelAddress, error: unknown) => void
/** The pass that asks a tile: its feedback `frame`, and the seat `by` whose frames they are. */
export type LevelAsk = { frame: number; by?: object }
/** The engine's own level read (`createTextureLevelReader`), told by `held` that it is wanted no
 *  more; a reader of one argument ignores it. */
type HeldRead = (request: TextureLevelRequest, held?: AbortSignal) => Promise<TextureLevel>

/** Cooked-level reads in flight at most: beyond that, a level waits for the next image. */
const MAX_LEVEL_READS = 6
const always = () => true

/** What the level `address` names is read under for the cook `cook`: the format and the decoding
 *  are in it — a session that changes family mid-life reads the other file, or the same decoded. */
const levelKey = (
  cook: string,
  { sha256, atlas, level, format, rgba, texels }: TextureLevelAddress,
) =>
  `${cook}/${sha256}/${atlas}/${level}/${format}${rgba ? '/rgba' : ''}${texels ? `/${texels}` : ''}`

/** A read in flight: its landing, what lets it go (`held`), and the last pass that asked it — its
 *  frame (`Infinity` for none: never let go by a pass) and seat. */
type Launch = { landing: Promise<void>; held: AbortController; frame: number; by?: object }
/** The reads in flight of one store, every reader's, and the bytes they will hold once landed. */
type Flight = { pending: Map<string, Launch>; reading: number }
const flights = new WeakMap<TextureLevelStore, Flight>()
/** The one flight of `store`: made on first use, gone with the store. */
function flightOf(store: TextureLevelStore) {
  let flight = flights.get(store)
  if (!flight) flights.set(store, (flight = { pending: new Map(), reading: 0 }))
  return flight
}

/** The launches of one reader's level reads over the store's `flight`: `launch` runs `land`, a read
 *  that holds what it brings, under `id`, `bytes` once landed, asked by the pass `ask`; a failure
 *  told `failed` about `address` when it is its key's first in a row — a read let go (`ABANDONED`,
 *  its own or the one whose file's head it shared) is none. The failures and the count of reads
 *  landed are the reader's. */
function createLaunches(flight: Flight, retries: TextureLevelReader['retries']) {
  const failures = createReadFailures({ retries }),
    counts = { fetched: 0 }
  const launch = (
    id: string,
    address: TextureLevelAddress,
    bytes: number,
    failed: LevelFailed,
    ask: LevelAsk | undefined,
    land: (held: AbortSignal) => Promise<void>,
  ) => {
    flight.reading += bytes
    const held = new AbortController()
    const landing = land(held.signal)
      .then(() => {
        failures.passed(id)
        counts.fetched++
      })
      .catch((error: unknown) => {
        if (error === ABANDONED) return
        const { first, again } = failures.record(id, error)
        if (first || !again) failed(address, error)
      })
      .finally(() => {
        flight.pending.delete(id)
        flight.reading -= bytes
      })
    flight.pending.set(id, { landing, held, frame: ask?.frame ?? Infinity, by: ask?.by })
  }
  return { launch, failures, counts }
}

/** Each level's key under the cook `cook` (`levelKey`), by its address: made once a level whose
 *  address is kept (`materials/virtual/serveTile.ts`). */
function createLevelIds(cook: string) {
  const ids = new WeakMap<TextureLevelAddress, string>()
  return (address: TextureLevelAddress) => {
    let id = ids.get(address)
    if (id === undefined) ids.set(address, (id = levelKey(cook, address)))
    return id
  }
}

/** What tile `tx`, `ty` of a level is held under, made once for each tile a level has (a waiting
 *  tile asks every frame): its level's key and its place in the level. */
function createTileIds(levelIdOf: ReturnType<typeof createLevelIds>) {
  const ids = new WeakMap<TextureLevelAddress, Map<number, string>>()
  return (address: TextureLevelAddress, [width]: Size, tx: number, ty: number) => {
    let tiles = ids.get(address)
    if (!tiles) ids.set(address, (tiles = new Map()))
    const at = ty * ceilDiv(width, TILE_SIZE) + tx
    let id = tiles.get(at)
    if (id === undefined) tiles.set(at, (id = `${levelIdOf(address)}/${tx},${ty}`))
    return id
  }
}

/** What a reader's tile reads work over: its read, its store and the store's flight, its launches
 *  and its level keys. */
type TileReads = {
  read: HeldRead
  store: TextureLevelStore
  flight: Flight
  launches: ReturnType<typeof createLaunches>
  tileIdOf: ReturnType<typeof createTileIds>
}

/** `read` of tile `tx`, `ty` asked by the pass `ask`: its record alone, held under `id` once its
 *  length is the `bytes` its record implies; a read in flight, marked asked by that pass. */
function readTile(
  { read, store, flight, launches, tileIdOf }: TileReads,
  address: TextureLevelAddress,
  size: Size,
  failed: LevelFailed,
  tx: number,
  ty: number,
  roomFor: () => boolean,
  ask: LevelAsk | undefined,
): TextureLevel | 'waiting' | 'refused' {
  const id = tileIdOf(address, size, tx, ty)
  const held = store.level(id)
  if (held) return held
  if (!roomFor()) return 'refused'
  const pending = flight.pending.get(id)
  if (pending && ask) {
    pending.frame = ask.frame
    pending.by = ask.by
  }
  const busy = pending || launches.failures.blocked(id)
  if (busy || flight.pending.size >= MAX_LEVEL_READS) return 'waiting'
  // The record is reckoned where it is needed: a waiting tile asks every frame.
  const bytes = tileLevelBytes(tileRecord(...size, tx, ty, address.format).bytes, address),
    room = store.roomBytes
  if (bytes > room) return 'refused'
  // The reads in flight hold their room: one that fits only once they have landed waits for
  // them, rather than landing to evict a level read for a tile not cut yet.
  if (flight.reading + bytes > room) return 'waiting'
  launches.launch(id, address, bytes, failed, ask, async (letGo) => {
    const level = await read({ ...address, size, tx, ty }, letGo)
    if (level.byteLength !== bytes) throw new LevelBytesError(size, level.byteLength)
    store.keepLevel(id, level)
  })
  return 'waiting'
}

function createHeldLevels(read: TextureLevelReader) {
  const { store, key } = read,
    flight = flightOf(store),
    launches = createLaunches(flight, read.retries),
    reads: TileReads = {
      ...{ read, store, flight, launches },
      tileIdOf: createTileIds(createLevelIds(key)),
    }
  return {
    /**
     * What a tile is cut from — the block tile `tx`, `ty`'s record of the level `address` names,
     * as blocks or decoded — marked read, the level `size` texels wide and high; otherwise
     * `waiting` while its read is asked — launched here when none is in flight or held back, its
     * failure told `failed` — and `refused` when `roomFor` says the caller has no place for it, or
     * it cannot fit at all: nothing will come until room comes back, and nothing was read. `ask`,
     * the pass that asks it: one its pass no longer asks is let go (`drop`).
     */
    read(
      address: TextureLevelAddress,
      size: Size,
      failed: LevelFailed,
      tx = 0,
      ty = 0,
      roomFor: () => boolean = always,
      ask?: LevelAsk,
    ) {
      return readTile(reads, address, size, failed, tx, ty, roomFor, ask)
    },
    /** End of the pass of feedback `frame` of the seat `by` (`Infinity`: the seat at rest or
     *  leaving): every read in flight in its store that seat last asked before it is let go. */
    drop(frame: number, by?: object) {
      for (const pending of flight.pending.values())
        if (pending.by === by && pending.frame < frame) pending.held.abort(ABANDONED)
    },
    /** Reads in flight in its store, every reader's. */
    get inFlight() {
      return flight.pending.size
    },
    get fetched() {
      return launches.counts.fetched
    },
    /** Bytes the levels held take in the page cache, every cook's. */
    get bytes() {
      return store.levelBytes
    },
    /** Held when every read in flight in its store has succeeded or failed. */
    settled: () =>
      Promise.all(Array.from(flight.pending.values(), ({ landing }) => landing)).then(
        () => undefined,
      ),
  }
}

export type HeldLevels = ReturnType<typeof createHeldLevels>

const made = new WeakMap<TextureLevelReader, HeldLevels>()

/** The one held-level read of `read`, every tile's: made on first use, gone with its reader. */
export function heldLevelsOf(read: TextureLevelReader) {
  let levels = made.get(read)
  if (!levels) made.set(read, (levels = createHeldLevels(read)))
  return levels
}
