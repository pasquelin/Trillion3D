import { ceilDiv, floorLog2, nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { reversedMortonOffset } from '../../../../math/src/sequence/reversedMorton.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { MAX_IMPRINT_LEVEL, MIN_IMPRINT_LEVEL, distanceBin, pagesAlong } from './imprintResolution.ts'
import { imprintDistance } from './imprintScene.ts'
import { mipOf, servesFinePage, type Vec3 } from './imprintTypes.ts'
import { surfaceAtlasFrozen } from './lightingMath.ts'
import { isMapped, type HeldRequest, type SurfaceAtlas } from './state.ts'

/**
 * THE FEEDBACK of the rays that read the imprints, as the CPU takes it: an image or two after the rays
 * made it, read back from the GPU.
 *
 * A ray that hits a imprint reads the finest page of it that is in the atlas. In one pixel of each tile
 * of the image (`feedbackTileSize`, the tile's place changing from image to image), it also writes
 * which page it would have read at the level its cone of rays calls for: the imprint, that level, the
 * page. The GPU lists each distinct page once, with the number of times it was written, at most
 * `feedbackUniqueElements` of them (the first the table of pages finds, not the most hit); the CPU
 * reads them here. A page that is in the atlas is kept in it: it
 * was read, its key in the eviction heap is the image. A page that is not is requested, if it was
 * hit often enough, behind the requests of the coarse mips: its distance, for the bin it falls in
 * (`distanceBin`), is 25 metres more than the imprint's, and up to 25 more the fewer hits it had.
 *
 * The buffer is a word that says how many elements follow it, in its first element's place, then the
 * elements, two words each:
 *
 * - the first: the imprint's index in the low 24 bits, the level asked for in the high 8;
 * - the second: the page's column in the low 8 bits, its row in the next 8, the number of hits in the
 *   high 16.
 */

/** Whether an image makes the feedback's buffer: the setting is on and the cache is not frozen. */
export const feedbackAllocated = (settings: SurfaceAtlasSettings) =>
  settings.surfaceAtlasFeedback && !surfaceAtlasFrozen(settings)

/** The side of a tile of the image the feedback writes one element in: a power of two. */
export const feedbackTileSize = (settings: SurfaceAtlasSettings) =>
  nextPow2(clamp(settings.surfaceAtlasFeedbackTileSize, 1, 256))

/** The elements the compacted feedback holds at most: a power of two. */
export const feedbackUniqueElements = (settings: SurfaceAtlasSettings) =>
  nextPow2(clamp(settings.surfaceAtlasFeedbackUniqueElements, 1, 16384))

/** The elements the feedback of an image of `width` × `height` pixels holds before it is compacted:
 *  one for each tile. */
export const feedbackBufferSize = (width: number, height: number, tileSize: number) =>
  ceilDiv(width, tileSize) * ceilDiv(height, tileSize)

/**
 * The place in a tile of `tileSize` pixels a feedback element is written at in the image `frame`: the
 * image's number in the tile's square of positions, its bits reversed — so that consecutive images
 * cover the tile evenly — and unfolded along a Morton curve into a column and a row.
 */
export function feedbackTileJitter(frame: number, tileSize: number): [number, number] {
  const place = reversedMortonOffset(frame, tileSize)
  return [place & (tileSize - 1), place >>> floorLog2(tileSize)]
}

/** The feedback of an image, read back. */
export interface Feedback {
  /** The buffer: the count, then the elements, two words each. */
  readonly words: Uint32Array
  /** The elements the buffer was made for, the count's place included. */
  readonly capacity: number
  /** The elements the image's feedback held before it was compacted (`feedbackBufferSize`). */
  readonly bufferSize: number
}

/** The distance of the nearest eye from the box of the imprint `imprint`. */
function nearestEye(cache: SurfaceAtlas, imprint: number, origins: readonly Vec3[]) {
  const box = cache.imprints.at(imprint)
  let nearest = Infinity
  for (let at = 0; at < origins.length; at++) {
    const eye = origins[at]
    nearest = Math.min(nearest, imprintDistance(box, eye[0], eye[1], eye[2]))
  }
  return nearest
}

/**
 * Takes the feedback into the cache: a page that is in the atlas and unlocked is read, at this
 * feedback frame; the others are requests, written over the requests `requests` holds from its first on — each held
 * and written again by the next call — and counted into `histogram` (one count for each of the bins of the
 * distance). How many it wrote.
 */
export function feedbackRequests(
  cache: SurfaceAtlas,
  feedback: Feedback,
  origins: readonly Vec3[],
  requests: HeldRequest[],
  histogram: Int32Array,
) {
  let written = 0
  cache.stats.hiResPagesToAdd = 0
  const { words, capacity, bufferSize } = feedback
  const count = Math.min(words[0], capacity - 1)
  for (let at = 0; at < count; at++) {
    const first = words[(at + 1) * 2],
      second = words[(at + 1) * 2 + 1]
    const hits = second >>> 16
    const imprintIndex = first & 0xffffff
    if (!cache.imprints.has(imprintIndex)) continue
    const resLevel = clamp(first >>> 24, MIN_IMPRINT_LEVEL, MAX_IMPRINT_LEVEL)
    const imprint = cache.imprints.at(imprintIndex)
    const pagesX = pagesAlong(resLevel, imprint.resBiasX)
    const column = clamp(second & 0xff, 0, pagesX - 1)
    const row = clamp((second >>> 8) & 0xff, 0, pagesAlong(resLevel, imprint.resBiasY) - 1)
    const localPage = column + row * pagesX
    const mip = mipOf(imprint, resLevel)
    const pageIndex = mip.spanSize > 0 ? mip.spanOffset + localPage : -1
    // A report says a ray read the page, however few it had: a page kept only while it passes the hits a request must would leave and be asked again for ever, a capture
    // an image on Emerald with few hits to pass. DEVIATION, declared: the reference ties both to its 16.
    if (pageIndex >= 0 && isMapped(cache.pages.at(pageIndex))) {
      if (!mip.locked) cache.unlocked.update(cache.feedbackFrame, pageIndex)
      continue
    }
    if (!(hits > cache.settings.surfaceAtlasFeedbackMinPageHits)) continue
    // A page asked for is served after the coarse mips, the sooner the more it was hit.
    const distance = nearestEye(cache, imprintIndex, origins) + 2500 + 2500 * (1 - hits / bufferSize)
    const bin = distanceBin(distance)
    histogram[bin]++
    const request = (requests[written++] ??= { imprint: 0, resLevel: 0, localPage: 0, bin: 0 })
    request.imprint = imprintIndex
    request.resLevel = resLevel
    request.localPage = localPage
    request.bin = bin
    // Counted as work left only where the update serves it (`servesFinePage`): a page of a imprint the view does not keep, or under the imprint's coarsest
    // level, is asked by the rays every image and dropped by every update — counted, it kept a still view drawing for ever.
    if (servesFinePage(imprint, resLevel)) cache.stats.hiResPagesToAdd++
  }
  return written
}
