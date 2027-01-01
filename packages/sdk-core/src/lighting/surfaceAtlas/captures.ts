import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { MIN_IMPRINT_LEVEL, PAGE_SIZE } from './imprintResolution.ts'
import {
  imprintIsAllocated,
  imprintMipDesc,
  mipOf,
  servesFinePage,
  type Imprint,
} from './imprintTypes.ts'
import { feedbackTileSize } from './feedback.ts'
import { maxTileCapturesPerFrame } from './requests.ts'
import { updateFrameFrozen } from './lightingMath.ts'
import { captureAtlasPages, createPageAllocator, type PageAllocator } from './pageAllocator.ts'
import { askAgain } from './planMemo.ts'
import {
  isLockedMip,
  isMapped,
  type IndexList,
  type SurfaceAtlas,
  type SurfaceRequest,
} from './state.ts'
import {
  evictOldest,
  freeAtlasSurface,
  mapPage,
  reallocAtlasSurface,
  updateMipHierarchy,
} from './virtualSurface.ts'

/**
 * THE CAPTURES: what the surface atlas makes of the requests an image serves — which pages are
 * mapped in the atlas, which are drawn, in what order the room is made.
 *
 * A request for the coarsest mip of an imprint is served first, in the order of the requests: the room
 * for all its pages is made — by letting pages of the finer mips that were not read for two
 * feedback frames leave —, and where there is none the level is lowered until there is; the old
 * coarsest mip and the levels under the new one are freed; the new mip is made, locked, and every
 * page of it is mapped and queued for a capture. A request for one finer page waits until the
 * coarse ones are served, then is served the same way, a page at a time, in the room it can make by
 * letting pages leave that no feedback read for as many frames as a tile of the feedback has pixels.
 * The pages are drawn in a CAPTURE ATLAS smaller than the atlas, so what an image can capture is
 * bounded by its size as well as by the budget of pages.
 *
 * Then the pages that changed (`recapture`, asked by a change of the materials) and the oldest
 * captured (a share of the budget, `surfaceAtlasImprintCaptureRefreshFraction`) are captured again, in
 * what room the image has left; and the pages no feedback read for `surfaceAtlasNumFramesToKeepUnusedPages`
 * leave the atlas. The imprints whose pages came or went have their mips tidied (`updateMipHierarchy`).
 */

/** A rectangle of texels. */
export interface AtlasRect {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

/** A page to capture, or to copy from another imprint's capture. */
export interface CapturePage {
  /** The imprint and the page of the page table. */
  readonly imprint: number
  readonly page: number
  /** The placement the imprint belongs to. */
  readonly placement: number
  /** Where in the capture atlas it is drawn, and where in the atlas it goes. */
  readonly captureRect: AtlasRect
  readonly atlasRect: AtlasRect
  /** The part of the imprint it covers, in the imprint's UV: `x0, y0, x1, y1`. */
  readonly uv: readonly [number, number, number, number]
  /** Whether the light the page's imprint held is carried into the page's texels: the imprint had pages before
   *  the image. */
  readonly resampleLighting: boolean
  /** Whether its mesh deforms (`MeshImprints.deforms`): its surface comes to texels that held none. */
  readonly deforms: boolean
  /** Whether the copy is mirrored. */
  readonly axisXFlipped: boolean
  /** The imprint whose texels it takes instead of being drawn, -1 if it is drawn. */
  readonly copyImprint: number
  /** Whether it is the periodic refresh of a page the cache already holds, which follows what the
   *  materials change: it rewrites the page's surface and carries the light the page holds, so it asks
   *  nothing of the lighting. */
  readonly refresh: boolean
}

/** What an image captures. */
export interface CaptureWork {
  readonly pages: CapturePage[]
  /** The texels of the pages in the atlas. */
  texels: number
  /** Whether any page copies an imprint. */
  hasImprintCopy: boolean
  /** Whether the atlas was remade or emptied: its textures start again. */
  reset: boolean
}

/** A finer page asked for, kept until the coarse mips are served. */
interface FinePage {
  readonly imprint: number
  readonly resLevel: number
  readonly localPage: number
}

/** What serving the requests of an image works with. */
interface Capturing {
  readonly cache: SurfaceAtlas
  readonly work: CaptureWork
  /** The capture atlas, and its side in pages. */
  readonly space: PageAllocator
  readonly spacePages: number
  /** The imprints whose pages came or went. */
  readonly dirty: IndexList
  readonly ready: (placement: number) => boolean
}

/** The share of an image's captures that may capture pages again, from 0 to 1. */
const refreshFraction = (settings: SurfaceAtlasSettings) =>
  clamp(settings.surfaceAtlasImprintCaptureRefreshFraction, 0, 1)

/** The texels of the capture atlas that may recapture pages in an image: a share of the atlas, at
 *  least a page. */
function refreshTexels(settings: SurfaceAtlasSettings, spacePages: number) {
  const fraction = refreshFraction(settings)
  if (!(fraction > 0)) return 0
  const side = spacePages * PAGE_SIZE
  return Math.trunc(Math.max(side * side * fraction, PAGE_SIZE * PAGE_SIZE))
}

/** The pages that may be recaptured in an image: a share of the budget, at least one. */
function refreshPageCount(settings: SurfaceAtlasSettings, budget: number) {
  const fraction = refreshFraction(settings)
  return fraction > 0 ? Math.trunc(clamp(budget * fraction, 1, budget)) : 0
}

/** Queues the mapped page `pageIndex` of the imprint `imprintIndex` for a capture: it takes a place in the
 *  capture atlas and counts as captured at this frame; `refresh` marks the periodic refresh of a page
 *  that holds its light (`CapturePage.refresh`). Whether it was queued: the capture atlas may have no
 *  room. */
function queuePage(
  c: Capturing,
  imprintIndex: number,
  pageIndex: number,
  resample: boolean,
  axisXFlipped = false,
  copyImprint = -1,
  refresh = false,
) {
  const { cache, work } = c
  const page = cache.pages.at(pageIndex)
  const place = c.space.allocate(page.subWidth, page.subHeight)
  if (!place) return false
  const { placement } = cache.meshImprints.at(cache.imprints.at(imprintIndex).meshImprints)
  work.pages.push({
    imprint: imprintIndex,
    page: pageIndex,
    placement,
    captureRect: place,
    atlasRect: { minX: page.minX, minY: page.minY, maxX: page.maxX, maxY: page.maxY },
    uv: [page.uvX0, page.uvY0, page.uvX1, page.uvY1],
    resampleLighting: resample,
    deforms: !!cache.placements.get(placement)?.mesh.deforms,
    axisXFlipped,
    copyImprint,
    refresh,
  })
  cache.captured.update(cache.frame, pageIndex)
  work.texels += (page.maxX - page.minX) * (page.maxY - page.minY)
  return true
}

/** Whether the atlas has room for the mip of `imprint` at `level`, or for one page of it. */
const hasRoom = (c: Capturing, imprint: Imprint, level: number, singlePage: boolean) =>
  c.cache.allocator.isSpaceAvailable(imprintMipDesc(imprint, level), singlePage)

/** The level the coarsest mip of `imprint` can be made at: `level` if the atlas has room, or can be
 *  given it by pages leaving; else the highest below it that fits; -1 if none does, or if the capture
 *  atlas lacks the room. */
function levelThatFits(c: Capturing, imprint: Imprint, level: number) {
  let fits = true
  while (!hasRoom(c, imprint, level, false)) {
    if (!evictOldest(c.cache, 2, c.dirty)) {
      fits = false
      break
    }
  }
  while (!fits && level > MIN_IMPRINT_LEVEL) {
    level--
    fits = hasRoom(c, imprint, level, false)
  }
  return fits && c.space.isSpaceAvailable(imprintMipDesc(imprint, level), false) ? level : -1
}

/** Makes the coarsest mip of the imprint `imprintIndex` at `level`, as `request` asked, and queues all its
 *  pages: copied from the imprint's own finer pages when it lowers its level, else from an imprint of its
 *  kind that has the texels, else drawn. */
function makeCoarsestMip(c: Capturing, request: SurfaceRequest, level: number) {
  const { cache } = c
  const imprint = cache.imprints.at(request.imprint)
  imprint.visible = true
  imprint.desiredOnLastAlloc = request.resLevel
  // Served, the imprint asks no more, or asks for another push: the law asks its mesh imprints again.
  askAgain(cache, cache.meshImprints.at(imprint.meshImprints))
  const resample = imprintIsAllocated(imprint)
  const fromSelf = cache.allowDownsampleFromSelf && resample && level <= imprint.minResLevel
  freeAtlasSurface(cache, imprint, imprint.minResLevel, imprint.minResLevel)
  freeAtlasSurface(cache, imprint, imprint.minResLevel, level - 1)
  reallocAtlasSurface(cache, imprint, request.imprint, level, true)
  let copyImprint = -1,
    flipped = false
  if (fromSelf) copyImprint = request.imprint
  else if (cache.allowImprintSharing) {
    const match = cache.sharing.find(imprint.sharingId, imprint.minResLevel)
    if (match) {
      copyImprint = match.imprint
      flipped = imprint.axisXFlipped !== match.axisXFlipped
    }
  }
  const mip = mipOf(imprint, imprint.minResLevel)
  for (let local = 0; local < mip.sizeX * mip.sizeY; local++) {
    const index = mip.spanOffset + local
    if (isMapped(cache.pages.at(index))) continue
    mapPage(cache, mip, index)
    if (!isMapped(cache.pages.at(index))) continue
    queuePage(c, request.imprint, index, resample, flipped, copyImprint)
    if (copyImprint >= 0) c.work.hasImprintCopy = true
  }
  c.dirty.add(request.imprint)
}

/** Serves a request for the coarsest mip of an imprint. */
function serveCoarse(c: Capturing, request: SurfaceRequest) {
  const imprint = c.cache.imprints.at(request.imprint)
  const level = levelThatFits(c, imprint, request.resLevel)
  const placement = c.cache.meshImprints.at(imprint.meshImprints).placement
  if (level >= 0 && c.ready(placement)) makeCoarsestMip(c, request, level)
}

/** Serves a request for one finer page: the room for it, the page mapped and queued. */
function serveFine(c: Capturing, fine: FinePage) {
  const { cache } = c
  const imprint = cache.imprints.at(fine.imprint)
  if (!(fine.resLevel > imprint.minResLevel)) return
  let fits = true
  const keep = feedbackTileSize(cache.settings) ** 2
  while (!hasRoom(c, imprint, fine.resLevel, true)) {
    if (!evictOldest(cache, keep, c.dirty)) {
      fits = false
      break
    }
  }
  if (!c.space.isSpaceAvailable(imprintMipDesc(imprint, fine.resLevel), true)) fits = false
  if (!fits || !c.ready(cache.meshImprints.at(imprint.meshImprints).placement)) return
  const resample = imprintIsAllocated(imprint)
  reallocAtlasSurface(cache, imprint, fine.imprint, fine.resLevel, false)
  const mip = mipOf(imprint, fine.resLevel)
  const index = mip.spanOffset + fine.localPage
  if (isMapped(cache.pages.at(index))) return
  mapPage(cache, mip, index)
  if (!isMapped(cache.pages.at(index))) return
  queuePage(c, fine.imprint, index, resample)
  c.dirty.add(fine.imprint)
}

/** Queues the mapped page `pageIndex` for a capture again, with the light it held resampled, if
 *  the capture atlas has room for it; whether it did. `refresh` says it is the periodic refresh
 *  (`refreshOldest`), which never takes a page still pending. */
function recapturePage(c: Capturing, pageIndex: number, refresh = false) {
  const page = c.cache.pages.at(pageIndex)
  const imprint = c.cache.imprints.at(page.imprint)
  return (
    c.space.isSpaceAvailable(imprintMipDesc(imprint, page.resLevel), true) &&
    queuePage(c, page.imprint, pageIndex, true, false, -1, refresh)
  )
}

/** Captures again the pages asked for — by a change of a mesh (`invalidatePlacement`, the one the invalidation setting gates), by what they
 *  read that landed (`pageReads.ts`) —, the oldest request first. */
function recaptureInvalidated(c: Capturing) {
  const { recapture } = c.cache
  while (recapture.size > 0) {
    if (!recapturePage(c, recapture.top())) break
    recapture.pop()
  }
}

/** Captures again the pages captured longest ago, as many as a share of the budget and of the
 *  capture atlas allow, to follow what the materials change: only those captured before the surfaces
 *  last changed (`SurfaceAtlas.surfacesChangedAt`): surfaces that hold still cost nothing, a quarter
 *  of the frame of a small scene. */
function refreshOldest(c: Capturing, budget: number) {
  const { cache, work } = c
  let texelsLeft = refreshTexels(cache.settings, c.spacePages)
  let pagesLeft = Math.min(refreshPageCount(cache.settings, budget), budget - work.pages.length)
  while (cache.captured.size > 0) {
    const index = cache.captured.top()
    if (cache.frame - cache.captured.keyOf(index) <= 0) break
    if (cache.captured.keyOf(index) > cache.surfacesChangedAt) break
    const page = cache.pages.at(index)
    // A page whose capture is still on its way back holds no light to refresh yet; capturing it
    // again would stamp it anew, so the capture on its way could never confirm it.
    if (page.pending) break
    if (isMapped(page)) {
      const desc = imprintMipDesc(cache.imprints.at(page.imprint), page.resLevel)
      texelsLeft -= desc.pageResolutionX * desc.pageResolutionY
      pagesLeft -= 1
    }
    if (texelsLeft < 0 || pagesLeft < 0 || !recapturePage(c, index, true)) break
  }
}

/** Whether the refresh still owes a capture to a page captured no later than the update frame `since`: what `refreshOldest` would take
 *  next, were the surfaces to have changed at `since`, none where it can take nothing (no share of the budget, no budget, a frozen cache). */
export function refreshOwed(cache: SurfaceAtlas, since: number) {
  const { captured, settings } = cache
  if (captured.size === 0 || !(refreshFraction(settings) > 0)) return false
  if (maxTileCapturesPerFrame(settings) <= 0 || updateFrameFrozen(settings)) return false
  const index = captured.top()
  return captured.keyOf(index) <= since && !cache.pages.at(index).pending
}

/** Whether pages asked to be captured again (`SurfaceAtlas.recapture`: a material written, what a page read landed) wait for an image to capture
 *  them, none where it can take none (no budget, a frozen cache). */
export function recaptureOwed(cache: SurfaceAtlas) {
  const { recapture, settings } = cache
  if (recapture.size === 0) return false
  return maxTileCapturesPerFrame(settings) > 0 && !updateFrameFrozen(settings)
}

/**
 * Serves `requests` (`planRequests`), at most `budget` pages queued in all, then the recaptures and
 * the evictions; returns what the image captures. `ready(placement)` says whether a placement's
 * mesh can be drawn yet: one that cannot waits.
 */
export function processRequests(
  cache: SurfaceAtlas,
  requests: readonly SurfaceRequest[],
  budget: number,
  ready: (placement: number) => boolean = () => true,
): CaptureWork {
  const spacePages = captureAtlasPages(cache.settings, cache.atlasPages)
  const c: Capturing = {
    cache,
    work: { pages: [], texels: 0, hasImprintCopy: false, reset: false },
    space: createPageAllocator(spacePages, spacePages),
    spacePages,
    dirty: createMarkedList(),
    ready,
  }
  const fine: FinePage[] = []
  for (const request of requests) {
    if (isLockedMip(request)) serveCoarse(c, request)
    else if (cache.imprints.has(request.imprint)) {
      const imprint = cache.imprints.at(request.imprint)
      if (servesFinePage(imprint, request.resLevel))
        fine.push({
          imprint: request.imprint,
          resLevel: request.resLevel,
          localPage: request.localPage,
        })
    }
    if (c.work.pages.length + fine.length >= budget) break
  }
  for (const page of fine) serveFine(c, page)
  // The copies read the atlas as it was before this image: the sharing is told only now.
  cache.sharing.flush(cache.imprints)
  recaptureInvalidated(c)
  refreshOldest(c, budget)
  const keep = Math.max(cache.settings.surfaceAtlasNumFramesToKeepUnusedPages, 0)
  while (evictOldest(cache, keep, c.dirty)) continue
  tidyMips(cache, c.dirty)
  return c.work
}

/** The imprints `dirty` lists have their mips tidied, and are told changed. */
function tidyMips(cache: SurfaceAtlas, dirty: IndexList) {
  for (let at = 0; at < dirty.count; at++) {
    const index = dirty.list[at]
    updateMipHierarchy(cache, cache.imprints.at(index))
    cache.changes.imprints.add(index)
  }
}

/** Lets every page that is not locked leave the atlas, the imprints' mips tidied after: the optional pages the feedback asked for go, the coarsest level of each imprint stays
 *  (`surfaceAtlasForceEvictHiResPages`). */
export function evictWholeAtlas(cache: SurfaceAtlas) {
  const dirty = createMarkedList()
  while (evictOldest(cache, 0, dirty)) continue
  tidyMips(cache, dirty)
}
