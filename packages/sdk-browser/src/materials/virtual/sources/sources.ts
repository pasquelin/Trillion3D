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

/** Level reads, decoded levels and their bytes, every cache's; none before a cache is held. */
function heldCounts(
  levels: ReadonlySet<HeldLevels>,
  stores: ReadonlyMap<TextureLevelStore, HeldLevels>,
) {
  return {
    get inFlight() {
      let inFlight = 0
      for (const held of stores.values()) inFlight += held.inFlight
      return inFlight
    },
    get fetched() {
      let fetched = 0
      for (const held of levels) fetched += held.fetched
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
function sourcesSettled(
  scratches: ReturnType<typeof createScratches>,
  stores: ReadonlyMap<TextureLevelStore, HeldLevels>,
) {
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

/** `texture`'s cache is read from: a chain baked past its tail, catalogued at open or appended. */
function holdLevels(
  levels: Set<HeldLevels>,
  stores: Map<TextureLevelStore, HeldLevels>,
  texture: TileTexture,
) {
  if (texture.source.kind !== 'baked') return
  const { read } = texture.source,
    held = heldLevelsOf(read)
  levels.add(held)
  if (!stores.has(read.store)) stores.set(read.store, held)
}

/** A host texture's new picture, copied again from its working texture (`refresh`); false when it
 *  no longer fits its slot, which its owner is told — its size moved, its tiles laid out at the old
 *  one, or it went live over its cooked chain or was given back —, and for a cooked chain, whose
 *  texels are its own. A model's image, live or given back (`writtenImages`) — over a chain or
 *  not —, counts the places it copied as refreshed, and on its texture (`TileTexture.landed`): the
 *  cards follow them as they follow tiles landing (`../../../lighting/surfaceCache/landingFollow.ts`),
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

/**
 * Where a tile's texels come from, and how they reach the pool of its lane: a cooked level decoded
 * by the browser, or a block tile's record as the file holds it, held in the page cache, or a
 * working texture built from the host image, which only the lossless lane receives. A tile whose
 * source is not yet in hand is not served; it will come back on the next feedback. A host texture's
 * tail takes the same path, one temporary working texture at a time.
 */
export function createTileSources(options: SourcesOptions) {
  const { device, counters, encoding, onFailure } = options
  // The held-level read of each cache the atlases catalogue (`hold`): the session's own, a joined
  // model's; and one of them per store, whose reads in flight and bytes are every cook's there.
  const levels = new Set<HeldLevels>()
  const stores = new Map<TextureLevelStore, HeldLevels>()
  const failed = levelFailed(onFailure)
  const build: Build = (atlas, slot) => buildHostScratch(device, counters, atlas, slot)
  const scratches = createScratches(device, build, options.onFailure)
  const { onPictureSize, onPictureMoved } = options
  const sources: Sources = {
    device,
    counters,
    encoding,
    failed,
    build,
    scratches,
    onPictureSize,
    onPictureMoved,
  }
  const counts = heldCounts(levels, stores)
  return joined({
    release: (atlas: WebgpuTileAtlas, slot: number) => scratches.release(scratchId(atlas, slot)),
    /** The level reads of every cache held, counted together; none before one is. */
    get levels() {
      return levels.size ? counts : undefined
    },
    /** `texture`'s cache is read from: a chain baked past its tail, catalogued at open or appended. */
    hold: (texture: TileTexture) => holdLevels(levels, stores, texture),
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
    /**
     * A host texture's new picture (#362): the texture turns live — it keeps one working texture
     * of its own size, refilled in place from now on —, and its tail and resident tiles are
     * copied again from it: the picture's turn, its mips and the copies one submit. A texture
     * whose picture never moves never gets here; one whose size moved is not copied — false —: it
     * takes a new slot (`onPictureSize`), as does a cooked chain whose record's picture went live,
     * and a live picture given back to its chain.
     */
    refresh: (atlas: WebgpuTileAtlas, slot: number) => refreshHost(sources, atlas, slot),
    /** Bytes the live textures' working textures hold, mips included, beside the pool. */
    get liveBytes() {
      return scratches.liveBytes
    },
    /** End of pass: its copies submitted, its working textures freed — all but those built for
     *  tiles whose feedback, `frame`, has not come round since they were asked. */
    endPass(encoder?: GPUCommandEncoder, frame?: number, by?: object) {
      if (encoder) device.queue.submit([encoder.finish()])
      scratches.drop(frame, by)
    },
    get reading() {
      return counts.inFlight > 0 || scratches.building !== undefined
    },
    settled: () => sourcesSettled(scratches, stores),
    destroy: () => scratches.destroy(),
  })
}
