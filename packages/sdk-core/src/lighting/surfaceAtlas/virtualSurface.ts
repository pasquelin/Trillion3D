import {
  MIN_IMPRINT_RESOLUTION,
  PAGE_SIZE,
  VIRTUAL_PAGE_SIZE,
  type MipDesc,
} from './imprintResolution.ts'
import {
  imprintIsAllocated,
  imprintMipDesc,
  mipOf,
  setDesiredLevel,
  updateLevelRange,
  type Imprint,
  type SurfaceMip,
} from './imprintTypes.ts'
import type { Allocation } from './pageAllocator.ts'
import { isMapped, newPage, type IndexList, type Page, type SurfaceAtlas } from './state.ts'

/**
 * THE VIRTUAL SURFACE OF AN IMPRINT: the pages of its mips in the page table, and which of them hold a
 * pool page of the atlas.
 *
 * An imprint keeps the pages of the mips it is asked for. The COARSEST mip is LOCKED: all its pages are
 * mapped when it is made, and stay mapped as long as the imprint is wanted. The finer mips are
 * UNLOCKED, made a page at a time as the rays report they would read it, and leave the atlas
 * oldest-read first when the atlas needs room or when they were not read for long. A page that is not
 * mapped reads the next coarser mip's page (`updateMipHierarchy`).
 */

/** The page table index of the `local`-th page of `mip`. */
const pageOf = (mip: SurfaceMip, local: number) => mip.spanOffset + local

/** A page of the mip described by `desc`, the `local`-th: its UV rectangle is its share of the
 *  imprint, widened by half a texel on each side it shares with a neighbour, so that a filtered read
 *  at its edge never leaves it. */
function virtualPage(imprintIndex: number, resLevel: number, desc: MipDesc, local: number) {
  const page = newPage()
  page.imprint = imprintIndex
  page.resLevel = resLevel
  if (desc.subAllocation) {
    page.subWidth = desc.resolutionX
    page.subHeight = desc.resolutionY
  }
  const across = desc.sizeInPagesX,
    down = desc.sizeInPagesY
  const column = local % across,
    row = Math.trunc(local / across)
  page.uvX0 = column / across
  page.uvY0 = row / down
  page.uvX1 = (column + 1) / across
  page.uvY1 = (row + 1) / down
  const half = 0.5 * (PAGE_SIZE - VIRTUAL_PAGE_SIZE)
  const borderX = (half * (page.uvX1 - page.uvX0)) / PAGE_SIZE
  const borderY = (half * (page.uvY1 - page.uvY0)) / PAGE_SIZE
  if (column > 0) page.uvX0 -= borderX
  if (row > 0) page.uvY0 -= borderY
  if (column < across - 1) page.uvX1 += borderX
  if (row < down - 1) page.uvY1 += borderY
  return page
}

/** The place of a mapped page in the atlas, as the allocator knows it. */
const placeOf = (page: Page): Allocation => ({
  pageX: page.physX,
  pageY: page.physY,
  minX: page.minX,
  minY: page.minY,
  maxX: page.maxX,
  maxY: page.maxY,
})

/** Makes the pages of the mip of `imprint` at `resLevel`, none mapped. */
function makeMip(
  cache: SurfaceAtlas,
  imprint: Imprint,
  imprintIndex: number,
  resLevel: number,
  mip: SurfaceMip,
  locked: boolean,
) {
  const desc = imprintMipDesc(imprint, resLevel)
  mip.locked = locked
  mip.sizeX = desc.sizeInPagesX
  mip.sizeY = desc.sizeInPagesY
  mip.resLevelX = desc.resLevelX
  mip.resLevelY = desc.resLevelY
  mip.spanSize = desc.sizeInPagesX * desc.sizeInPagesY
  mip.spanOffset = cache.pages.addSpan(mip.spanSize, (local) =>
    virtualPage(imprintIndex, resLevel, desc, local),
  )
  for (let local = 0; local < mip.spanSize; local++) cache.changes.pages.add(pageOf(mip, local))
  updateLevelRange(imprint)
  cache.changes.imprints.add(imprintIndex)
}

/** Locks the mapped pages of `mip`, or unlocks them: a locked page is never chosen to leave. */
function relock(cache: SurfaceAtlas, mip: SurfaceMip, lock: boolean) {
  for (let local = 0; local < mip.sizeX * mip.sizeY; local++) {
    const index = pageOf(mip, local)
    if (!isMapped(cache.pages.at(index))) continue
    if (lock) cache.unlocked.remove(index)
    else cache.unlocked.add(cache.feedbackFrame, index)
  }
  mip.locked = lock
}

/**
 * Makes the mip of `imprint` (the imprint `imprintIndex`) at `resLevel`, locked or not: its pages in the
 * page table, none mapped. A mip made already is only locked or unlocked, as asked. A locked mip
 * is also told to the sharing, as the coarsest the imprint now has.
 */
export function reallocAtlasSurface(
  cache: SurfaceAtlas,
  imprint: Imprint,
  imprintIndex: number,
  resLevel: number,
  lockPages: boolean,
) {
  const mip = mipOf(imprint, resLevel)
  if (mip.spanSize > 0 && mip.locked !== lockPages) relock(cache, mip, lockPages)
  else if (mip.spanSize === 0) makeMip(cache, imprint, imprintIndex, resLevel, mip, lockPages)
  if (cache.allowImprintSharing && lockPages && imprint.sharingId >= 0)
    cache.sharing.queueAddition(
      imprint.sharingId,
      imprintIndex,
      imprint.minResLevel,
      imprint.axisXFlipped,
    )
}

/** Gives the pool page of a mapped page back, and takes it out of the heaps that name it. */
function unmapPage(cache: SurfaceAtlas, locked: boolean, page: Page, pageIndex: number) {
  if (!isMapped(page)) return
  cache.captured.remove(pageIndex)
  cache.recapture.remove(pageIndex)
  if (!locked) cache.unlocked.remove(pageIndex)
  cache.allocator.free(placeOf(page), page.subWidth, page.subHeight)
  page.physX = -1
  page.physY = -1
  page.sampleBiasX = 0
  page.sampleBiasY = 0
  page.sampleResLevelX = 0
  page.sampleResLevelY = 0
  page.pending = false
}

/** Gives the page `pageIndex` of `mip` a pool page — or a part of one — if it has none: the
 *  first that is free. It counts as captured at this frame, and is pending: it reads itself once its
 *  capture is made (`confirmPages`), the next coarser page until then. */
export function mapPage(cache: SurfaceAtlas, mip: SurfaceMip, pageIndex: number) {
  const page = cache.pages.at(pageIndex)
  if (isMapped(page)) return
  const place = cache.allocator.allocate(page.subWidth, page.subHeight)
  if (place) {
    page.physX = place.pageX
    page.physY = place.pageY
    page.minX = place.minX
    page.minY = place.minY
    page.maxX = place.maxX
    page.maxY = place.maxY
    page.pending = true
    cache.captured.add(cache.frame, pageIndex)
    if (!mip.locked) cache.unlocked.add(cache.feedbackFrame, pageIndex)
  }
  cache.changes.pages.add(pageIndex)
}

/**
 * Frees the mips of `imprint` from level `from` to level `to`: their pages leave the atlas and the
 * page table. An imprint that gives up its coarsest mip leaves the sharing of its kind.
 */
export function freeAtlasSurface(cache: SurfaceAtlas, imprint: Imprint, from: number, to: number) {
  if (!imprintIsAllocated(imprint)) return
  for (let level = from; level <= to; level++) {
    const mip = mipOf(imprint, level)
    if (mip.spanSize === 0) continue
    if (
      cache.allowImprintSharing &&
      level === imprint.minResLevel &&
      imprint.sharingId >= 0 &&
      imprint.sharingIndex >= 0
    ) {
      cache.sharing.queueRemoval(imprint.sharingId, imprint.sharingIndex)
      imprint.sharingIndex = -1
    }
    for (let local = 0; local < mip.sizeX * mip.sizeY; local++) {
      const index = pageOf(mip, local)
      const page = cache.pages.at(index)
      unmapPage(cache, mip.locked, page, index)
      Object.assign(page, newPage())
      cache.changes.pages.add(index)
    }
    cache.pages.removeSpan(mip.spanOffset, mip.sizeX * mip.sizeY)
    mip.spanOffset = -1
    mip.spanSize = 0
    mip.locked = false
  }
  updateLevelRange(imprint)
}

/** Whether a read of `page` finds its own texels: it is mapped and its capture was made. */
const isReadable = (page: Page) => isMapped(page) && !page.pending

/** Whether any page of `mip` holds a pool page. */
function anyMapped(cache: SurfaceAtlas, mip: SurfaceMip) {
  for (let local = 0; local < mip.sizeX * mip.sizeY; local++)
    if (isMapped(cache.pages.at(pageOf(mip, local)))) return true
  return false
}

/** Has page `index` of `mip` read what the page of `parent` that covers it reads. */
function inheritFromParent(
  cache: SurfaceAtlas,
  mip: SurfaceMip,
  parent: SurfaceMip,
  local: number,
  index: number,
) {
  const column = local % mip.sizeX,
    row = Math.trunc(local / mip.sizeX)
  const parentColumn = Math.trunc((column * parent.sizeX) / mip.sizeX)
  const parentRow = Math.trunc((row * parent.sizeY) / mip.sizeY)
  const from = cache.pages.at(pageOf(parent, parentColumn + parentRow * parent.sizeX))
  const page = cache.pages.at(index)
  page.samplePage = from.samplePage
  page.sampleBiasX = from.sampleBiasX
  page.sampleBiasY = from.sampleBiasY
  page.sampleResLevelX = from.sampleResLevelX
  page.sampleResLevelY = from.sampleResLevelY
  cache.changes.pages.add(index)
}

/**
 * Tidies the mips of `imprint` after its pages came and went: a mip with no page mapped is freed, and
 * each page of the rest that is not mapped is made to read what the page of the next coarser mip
 * made that covers it reads, which is itself a page of the atlas or one that reads further up.
 */
export function updateMipHierarchy(cache: SurfaceAtlas, imprint: Imprint) {
  for (let level = imprint.minResLevel; level <= imprint.maxResLevel; level++) {
    const mip = mipOf(imprint, level)
    if (mip.spanSize > 0 && !anyMapped(cache, mip)) freeAtlasSurface(cache, imprint, level, level)
  }
  updateLevelRange(imprint)
  let parent = mipOf(imprint, imprint.minResLevel)
  for (let level = imprint.minResLevel + 1; level <= imprint.maxResLevel; level++) {
    const mip = mipOf(imprint, level)
    if (mip.spanSize === 0) continue
    for (let local = 0; local < mip.sizeX * mip.sizeY; local++) {
      const index = pageOf(mip, local)
      if (!isReadable(cache.pages.at(index))) inheritFromParent(cache, mip, parent, local, index)
    }
    parent = mip
  }
}

/**
 * The captures of the pages `pageIndices` were made: each reads itself from now on, and the pages of the
 * finer mips of its imprint that read through it follow. A page that is no longer pending, or no longer
 * mapped, is left as it is, and so is a page that is no longer held: the image's eviction, after the
 * capture was planned, can empty its mip, which then leaves (`updateMipHierarchy`).
 */
export function confirmPages(cache: SurfaceAtlas, pageIndices: Iterable<number>) {
  const imprints = new Set<number>()
  for (const index of pageIndices) {
    if (!cache.pages.has(index)) continue
    const page = cache.pages.at(index)
    if (!page.pending || !isMapped(page)) continue
    const mip = mipOf(cache.imprints.at(page.imprint), page.resLevel)
    page.pending = false
    page.samplePage = index
    page.sampleBiasX = Math.trunc(page.minX / MIN_IMPRINT_RESOLUTION)
    page.sampleBiasY = Math.trunc(page.minY / MIN_IMPRINT_RESOLUTION)
    page.sampleResLevelX = mip.resLevelX
    page.sampleResLevelY = mip.resLevelY
    cache.changes.pages.add(index)
    imprints.add(page.imprint)
  }
  for (const imprintIndex of imprints) {
    updateMipHierarchy(cache, cache.imprints.at(imprintIndex))
    cache.changes.imprints.add(imprintIndex)
  }
}

/**
 * Lets the page of the unlocked pages that was read longest ago leave the atlas, if it was last read
 * `maxFramesSinceUsed` feedback frames ago or more; its imprint is told to `dirty`. Whether one left.
 */
export function evictOldest(cache: SurfaceAtlas, maxFramesSinceUsed: number, dirty: IndexList) {
  const heap = cache.unlocked
  if (heap.size === 0) return false
  const index = heap.top()
  if (heap.keyOf(index) + maxFramesSinceUsed > cache.feedbackFrame) return false
  heap.pop()
  const page = cache.pages.at(index)
  if (isMapped(page)) {
    unmapPage(cache, false, page, index)
    dirty.add(page.imprint)
  }
  return true
}

/** Takes the imprint `imprintIndex` out of the atlas altogether: no level is wanted, no mip is kept. */
export function removeImprintFromAtlas(cache: SurfaceAtlas, imprintIndex: number) {
  const imprint = cache.imprints.at(imprintIndex)
  cache.stats.desiredTexels += setDesiredLevel(imprint, 0)
  imprint.desiredOnLastAlloc = 0
  freeAtlasSurface(cache, imprint, imprint.minResLevel, imprint.maxResLevel)
  cache.changes.imprints.add(imprintIndex)
}
