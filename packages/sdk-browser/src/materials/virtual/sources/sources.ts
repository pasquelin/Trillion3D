import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { TilePlace } from '../../texture/tiles.ts'
import { atlasKeyOf } from '../ids.ts'
import type { PoolEncoding } from '../../texture/blockFormats.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import { heldLevelsOf, type HeldLevels, type LevelFailed } from '../../texture/heldLevels.ts'
import type { TileScratch } from '../scratch.ts'
import { buildHostScratch, createScratches, type Build } from '../scratchBuilds.ts'
import { copyLiveTexture, pictureFills, pictureFits } from '../live.ts'
import { writtenImages } from '../../texture/liveImages.ts'
import type { TileKey } from '../page/pageTable.ts'
import type { TileCounters } from '../counters.ts'
import { serveBaked, serveHost, type Served, type TileAsk } from '../serveTile.ts'
import type { TileTexture } from '../tileTexture.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import type { TextureLevelStore } from '../../texture/levelReader.ts'

type SourcesOptions = {
  device: GPUDevice
  /** Which level file each lane samples: a family's blocks, or the lossless one. */
  encoding: PoolEncoding
  counters: TileCounters
  onFailure: (phase: string, error: unknown) => void
  /** A picture no longer fits its slot (`refreshHost`): its size moved, or it went live over its
   *  cooked chain, or was given back (`../live.ts`, `pictureFits`). */
  onPictureSize: (texture: Texture, kind: 'color' | 'data') => void
  /** A model's image copied in place (`refreshHost`, `writtenImages`): the sessions drawing it move
   *  their scene in place, a path traced image starting over. */
  onPictureMoved?: (texture: Texture, kind: 'color' | 'data') => void
}

/** The pass's encoder, opened at the first copy that needs it. */
type OpenEncoder = () => GPUCommandEncoder

/** What the sources hold: who hears a level read fail, and the working textures, live or built off
 *  the frame (`createScratches`). */
type Sources = {
  device: GPUDevice
  counters: TileCounters
  encoding: PoolEncoding
  failed: LevelFailed
  build: Build
  scratches: ReturnType<typeof createScratches>
  onPictureSize: SourcesOptions['onPictureSize']
  onPictureMoved: SourcesOptions['onPictureMoved']
}

/** A working texture's key: its slot and atlas as one number, nothing built per copy. */
const scratchId = (atlas: WebgpuTileAtlas, slot: number) => atlasKeyOf(atlas.kind, slot)

/** `use` on the working texture held, or on one built for it and freed after: never inside a
 *  pass — the textures built off the frame wait for the next pass. */
function withScratch(
  sources: Sources,
  atlas: WebgpuTileAtlas,
  slot: number,
  use: (s: TileScratch) => void,
) {
  const kept = sources.scratches.get(scratchId(atlas, slot)),
    scratch = kept ?? sources.build(atlas, slot)
  try {
    use(scratch)
  } finally {
    if (!kept) scratch.destroy()
  }
}

/** Serves a tile from its source (`Served`): a baked one through the held levels of its cache's
 *  reader, which it carries (`tileCatalogue`); a source of neither kind is refused by name. */
function serveTile(sources: Sources, ask: TileAsk, encoder: OpenEncoder): Served {
  const { source } = ask.atlas.textures[ask.key.slot]
  if (source.kind === 'baked') return serveBaked(sources, heldLevelsOf(source.read), source, ask)
  if (source.kind !== 'host') throw new Error('TEXTURE_TILE_WITHOUT_SOURCE')
  const id = scratchId(ask.atlas, ask.key.slot)
  return serveHost(sources.scratches, id, ask, encoder)
}

/** Queue of a host texture, copied from its working texture and submitted — at prepare, never
 *  inside a pass. */
function copyTail(sources: Sources, atlas: WebgpuTileAtlas, slot: number, place: TilePlace) {
  const { layout } = atlas.textures[slot]
  withScratch(sources, atlas, slot, (scratch) => {
    if (scratch.stale) scratch.reduce()
    const encoder = sources.device.createCommandEncoder({ label: 'Trillion3D texture tail' })
    scratch.copyTail(encoder, atlas.poolOf(slot).texture, place, layout.tail, layout.last)
    sources.device.queue.submit([encoder.finish()])
  })
}

/** Each cache's held-level read the atlases' slots read through (`hold`), with its store and how
 *  many slots read through it; and one of them per store, whose reads in flight and bytes are every
 *  cook's there. */
type HeldReads = {
  levels: Map<HeldLevels, { store: TextureLevelStore; slots: number }>
  stores: Map<TextureLevelStore, HeldLevels>
}

/** Level reads, decoded levels and their bytes, every cache's; none before a cache is held. */
function heldCounts({ levels, stores }: HeldReads) {
  return {
    get inFlight() {
      let inFlight = 0
      for (const held of stores.values()) inFlight += held.inFlight
      return inFlight
    },
    get fetched() {
      let fetched = 0
      for (const held of levels.keys()) fetched += held.fetched
      return fetched
    },
    get bytes() {
      let bytes = 0
      for (const held of stores.values()) bytes += held.bytes
      return bytes
    },
  }
}

/** Held once the working texture building and every cache's level reads have landed. */
function sourcesSettled(scratches: ReturnType<typeof createScratches>, { stores }: HeldReads) {
  const waits: Promise<unknown>[] = [Promise.resolve(scratches.building)]
  for (const held of stores.values()) waits.push(held.settled())
  return Promise.all(waits).then(() => undefined)
}

/** Who hears a level read fail: the failure reported with the address of the level. */
const levelFailed =
  (onFailure: (phase: string, error: unknown) => void): LevelFailed =>
  (address, error) =>
    onFailure(
      `texture-level-read-failed ${address.sha256}/${address.atlas}/${address.level}`,
      error,
    )

/** `texture`'s cache is read from: a chain baked past its tail, catalogued at open or appended,
 *  or handed over from a world that left (`../streamer/residency.ts`). */
function holdLevels({ levels, stores }: HeldReads, texture: TileTexture) {
  if (texture.source.kind !== 'baked') return
  const { read } = texture.source,
    held = heldLevelsOf(read),
    counted = levels.get(held)
  if (counted) counted.slots++
  else levels.set(held, { store: read.store, slots: 1 })
  if (!stores.has(read.store)) stores.set(read.store, held)
}

/** `texture`'s cache read from no more by its slot — given back, or handed over to another world's
 *  read —: once no slot reads through it, it is let go, and with it the world its reader is of; its
 *  store's reads and bytes counted through another of its caches, or none. */
function letGoLevels({ levels, stores }: HeldReads, texture: TileTexture | undefined) {
  if (texture?.source.kind !== 'baked') return
  const held = heldLevelsOf(texture.source.read),
    counted = levels.get(held)
  if (!counted || --counted.slots > 0) return
  levels.delete(held)
  if (stores.get(counted.store) !== held) return
  stores.delete(counted.store)
  for (const [other, { store }] of levels)
    if (store === counted.store) return void stores.set(store, other)
}

/** The level reads in flight in every store that the seat `by` last asked before `frame` let go
 *  (`HeldLevels.drop`). */
function dropLevels({ stores }: HeldReads, frame: number, by?: object) {
  for (const held of stores.values()) held.drop(frame, by)
}

/** A host texture's new picture (#362): the texture turns live — it keeps one working texture of
 *  its own size, refilled in place from now on —, and its tail and resident tiles are copied again
 *  from it: the picture's turn, its mips and the copies one submit. A texture whose picture never
 *  moves never gets here. False when it
 *  no longer fits its slot, which its owner is told — its size moved, its tiles laid out at the old
 *  one, or it went live over its cooked chain or was given back —, and for a cooked chain, whose
 *  texels are its own. A model's image, live or given back (`writtenImages`) — over a chain or
 *  not —, counts the places it copied as refreshed, and on its texture (`TileTexture.landed`): the
 *  imprints follow them as they follow tiles landing (`../../../lighting/surfaceAtlas/landingFollow.ts`),
 *  those that wear it captured again (`texturesLanded`), no tile served; and the sessions drawing it
 *  are told (`onPictureMoved`). A page's canvas or video, copied image after image, is neither.
 *  Every picture's places copied are counted `copied`, which a still classic sun follows. */
function refreshHost(sources: Sources, atlas: WebgpuTileAtlas, slot: number) {
  const entry = atlas.textures[slot]
  if (!pictureFills(entry)) {
    // A video with no frame fills nothing, and its frame moves the picture again: what is in place stays.
    if (entry.texture && !pictureFits(entry)) sources.onPictureSize(entry.texture, atlas.kind)
    return false
  }
  const { source } = entry
  if (source.kind !== 'host') return false
  let copied = 0
  sources.scratches.refresh(atlas, slot, scratchId(atlas, slot), (encoder, scratch) => {
    copied = copyLiveTexture(encoder, atlas, slot, scratch)
  })
  sources.counters.copied += copied
  if (!writtenImages.has(source.map)) return true
  sources.counters.refreshed += copied
  entry.landed = (entry.landed ?? 0) + copied
  sources.onPictureMoved?.(source.map, atlas.kind)
  return true
}

/** What serving a tile reads (`Sources`): the device and what the options name, who hears a level
 *  read fail, and the working textures built from the host images. */
function sourcesOf(options: SourcesOptions): Sources {
  const { device, counters, encoding, onFailure, onPictureSize, onPictureMoved } = options
  const build: Build = (atlas, slot) => buildHostScratch(device, counters, atlas, slot)
  const scratches = createScratches(device, build, onFailure)
  const failed = levelFailed(onFailure)
  return { device, counters, encoding, failed, build, scratches, onPictureSize, onPictureMoved }
}

/**
 * Where a tile's texels come from, and how they reach the pool of its lane: a cooked level decoded
 * by the browser, or a block tile's record as the file holds it, held in the page cache, or a
 * working texture built from the host image, which only the lossless lane receives. A tile whose
 * source is not yet in hand is not served; it will come back on the next feedback. A host texture's
 * tail takes the same path, one temporary working texture at a time.
 */
export function createTileSources(options: SourcesOptions) {
  const { device } = options
  // The held-level read of each cache the atlases catalogue (`hold`): the session's own, a joined
  // model's, another world's whose slots this one reads; and one of them per store.
  const reads: HeldReads = { levels: new Map(), stores: new Map() }
  const sources = sourcesOf(options),
    { failed, scratches } = sources
  const counts = heldCounts(reads)
  return joined({
    /** Slot `slot` of `atlas` given back: its working texture, and its cache's read (`letGo`). */
    release(atlas: WebgpuTileAtlas, slot: number) {
      scratches.release(scratchId(atlas, slot))
      letGoLevels(reads, atlas.textures[slot])
    },
    /** The level reads of every cache held, counted together; none before one is. */
    get levels() {
      return reads.levels.size ? counts : undefined
    },
    /** `texture`'s cache is read from: a chain baked past its tail, catalogued at open or appended. */
    hold: (texture: TileTexture) => holdLevels(reads, texture),
    /** `texture`'s cache read from no more by its slot, its source about to be another's. */
    letGo: (texture: TileTexture) => letGoLevels(reads, texture),
    /** Who hears a level read of theirs fail. */
    failed,
    /** Serves a tile from its source (`Served`). */
    serve: (
      atlas: WebgpuTileAtlas,
      key: TileKey,
      frame: number,
      encoder: OpenEncoder,
      by?: object,
    ) => serveTile(sources, { atlas, key, frame, by }, encoder),
    /** Queue of a host texture, copied from its working texture and submitted. */
    tail: (atlas: WebgpuTileAtlas, slot: number, place: TilePlace) =>
      copyTail(sources, atlas, slot, place),
    /** A host texture's new picture (#362), copied again from its working texture (`refreshHost`). */
    refresh: (atlas: WebgpuTileAtlas, slot: number) => refreshHost(sources, atlas, slot),
    /** Bytes the live textures' working textures hold, mips included, beside the pool. */
    get liveBytes() {
      return scratches.liveBytes
    },
    /** End of pass: its copies submitted, its working textures freed — all but those built for
     *  tiles whose feedback, `frame`, has not come round since they were asked —, and the level
     *  reads the seat `by` asked before it and no more let go. */
    endPass(encoder?: GPUCommandEncoder, frame?: number, by?: object) {
      if (encoder) device.queue.submit([encoder.finish()])
      scratches.drop(frame, by)
      if (frame !== undefined) dropLevels(reads, frame, by)
    },
    /** The seat `by` at rest or leaving: the working textures it asked or had built let go, the
     *  live ones kept (`forget`), and the level reads it asked; whether it held a working texture. */
    forget(by: object) {
      dropLevels(reads, Infinity, by)
      return scratches.forget(by)
    },
    get reading() {
      return counts.inFlight > 0 || scratches.building !== undefined
    },
    settled: () => sourcesSettled(scratches, reads),
    destroy: () => scratches.destroy(),
  })
}
