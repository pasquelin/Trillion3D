import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  isMapped,
  type SurfaceCache,
} from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'

/**
 * WHAT A PAGE READ AT ITS CAPTURE, so that what lands owes a capture to the pages that read it alone: the tiles landed of the
 * textures its placement wears (`texturesLanded`, `./capture/objectTextures.ts`), and whether the descent of its capture asked the
 * streaming for clusters it lacked (`takeCardAsks`, `./capture/cardRequests.ts`), drawing their parents. A capture that asked
 * nothing lacked nothing: no page that lands changes what it draws. Once what landed settles (`landingFollow.ts`), a page whose
 * capture asked, or whose textures took tiles since, is asked to be captured again (`SurfaceCache.recapture`, the reference's
 * `PagesToRecaptureHeap`, `LumenMeshCards.cpp:1165-1191` `InvalidateSurfaceCache`); one that read nothing that landed holds what it
 * shows. Two deliberate divergences from the reference. Its card captures ask the streaming for nothing: their culling configuration
 * is zeroed (`LumenSceneRendering.cpp:2965`, `FConfiguration CullingConfig = { 0 }`), so `bUpdateStreaming`, which has the raster
 * output its streaming requests (`NaniteCullRaster.cpp:4108`), is off, and its refresh draws every page again for ever; ours ask
 * (a building seen only in a reflection), and the cards of a still view cost nothing once what they read stands. And a page asked
 * again keeps its place, where `InvalidateSurfaceCache` moves a present page to the current frame (`LumenMeshCards.cpp:1184-1188`,
 * `Update`): a page whose reads land again before its capture would else go behind every page asked since, and wait while asks come.
 */
export function createPageReads(cache: SurfaceCache) {
  /** By page, the tiles landed of its placement's textures when it was last captured. */
  const tiles: number[] = []
  /** By page, how many times what landed was followed (`owe`) before its last capture. */
  const follows: number[] = []
  /** The pages whose last capture asked the streaming. */
  const asking = new Set<number>()
  /** By placement, the tiles landed of its textures as a follow reads them (`owe`): one map, emptied at each. */
  const landedNow = new Map<number, number>()
  let followed = 0
  /** The page `index` if it may be captured again: held — a card let go leaves a hole —, in the atlas, not on its way back, captured. */
  const owable = (index: number) => {
    if (!cache.pages.has(index)) return undefined
    const page = cache.pages.at(index)
    return isMapped(page) && !page.pending && tiles[index] !== undefined ? page : undefined
  }
  /** The page `index` asked to be captured again, keeping its place if it already is. */
  const oweOne = (index: number) => {
    if (!cache.recapture.has(index)) cache.recapture.add(cache.frame, index)
  }
  return joined({
    /** The page `page` was captured reading `landed` tiles of its textures: what an earlier capture of it asked is behind it. */
    captured(page: number, landed: number) {
      tiles[page] = landed
      follows[page] = followed
      asking.delete(page)
    },
    /**
     * The page `page` took its texels from another card's (`surfaceCacheAllowCardSharing`) or from its own finer pages
     * (`surfaceCacheAllowCardDownsampleFromSelf`): what they read is not its to know — its source's asks map images after that capture, a
     * downsample's source pages are freed by the copy, and a landing its source read may have been followed already —, so it is asked to
     * be captured on its own at once, once: the copy shows until then, and its own capture's reads stand for it after.
     */
    copied(page: number) {
      asking.delete(page)
      oweOne(page)
    },
    /**
     * The capture of the page `page` asked the streaming for clusters it lacked. Its asks map images after it: one that maps after what
     * landed was followed since that capture — the follow that did not wait for a quiet stream (`landingFollow.ts`) — is owed at once, the
     * next follow being for a landing that may never come; one whose clusters had not landed asks them again, once.
     */
    asked(page: number) {
      if (follows[page] === followed) asking.add(page)
      else if (owable(page)) oweOne(page)
    },
    /**
     * What landed settled: each page of the cache captured and not on its way that read it — its capture asked, or the textures of its
     * placement (`landedOf`, by placement) took tiles since — is asked to be captured again, keeping its place if it already is.
     */
    owe(landedOf: (placement: number) => number) {
      landedNow.clear()
      for (let index = 0; index < cache.pages.length; index++) {
        const page = owable(index)
        if (!page) continue
        const placement = cache.meshCards.at(cache.cards.at(page.card).meshCards).placement
        let now = landedNow.get(placement)
        if (now === undefined) landedNow.set(placement, (now = landedOf(placement)))
        if (asking.has(index) || now !== tiles[index]) oweOne(index)
      }
      asking.clear()
      followed++
    },
  })
}
