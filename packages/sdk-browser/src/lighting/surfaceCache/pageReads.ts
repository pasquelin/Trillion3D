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
 * capture asked, or whose textures took tiles since, is asked to be captured again (`SurfaceCache.recapture`, the reference's pages
 * to recapture, `LumenMeshCards.cpp` `InvalidateSurfaceCache`); one that read nothing that landed holds what it shows. The
 * reference's captures ask the streaming for nothing (`LumenSceneRendering.cpp`, `bUpdateStreaming` off) and its refresh draws every
 * page again for ever; here the cards of a still view cost nothing once what they read stands.
 */
export function createPageReads() {
  /** By page, the tiles landed of its placement's textures when it was last captured. */
  const tiles: number[] = []
  /** The pages whose last capture asked the streaming. */
  const asking = new Set<number>()
  return joined({
    /** The page `page` was captured reading `landed` tiles of its textures: what an earlier capture of it asked is behind it. */
    captured(page: number, landed: number) {
      tiles[page] = landed
      asking.delete(page)
    },
    /**
     * The page `page` took its texels from another card's (`surfaceCacheAllowCardSharing`) or from its own finer pages
     * (`surfaceCacheAllowCardDownsampleFromSelf`): what they read is not its to know — its source's asks map images after that capture, a
     * downsample's source pages are freed by the copy, and a landing its source read may have been followed already —, so it is asked to
     * be captured on its own at once, once: the copy shows until then, and its own capture's reads stand for it after.
     */
    copied(cache: SurfaceCache, page: number) {
      asking.delete(page)
      if (!cache.recapture.has(page)) cache.recapture.add(cache.frame, page)
    },
    /** The capture of the pages `pages` asked the streaming for clusters it lacked. */
    asked(pages: readonly number[]) {
      for (const page of pages) asking.add(page)
    },
    /**
     * What landed settled: each page of `cache` captured and not on its way that read it — its capture asked, or the textures of its
     * placement (`landedOf`, by placement) took tiles since — is asked to be captured again, keeping its place if it already is.
     */
    owe(cache: SurfaceCache, landedOf: (placement: number) => number) {
      const landed = new Map<number, number>()
      for (let index = 0; index < cache.pages.length; index++) {
        const page = cache.pages.at(index)
        if (!isMapped(page) || page.pending || tiles[index] === undefined) continue
        const placement = cache.meshCards.at(cache.cards.at(page.card).meshCards).placement
        let now = landed.get(placement)
        if (now === undefined) landed.set(placement, (now = landedOf(placement)))
        if ((asking.has(index) || now !== tiles[index]) && !cache.recapture.has(index))
          cache.recapture.add(cache.frame, index)
      }
      asking.clear()
    },
  })
}
