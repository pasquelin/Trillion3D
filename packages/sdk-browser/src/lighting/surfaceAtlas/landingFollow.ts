import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
/** The images of a view that holds still without anything new landing before the stream counts as stopped, and the longest the imprints wait for that. */
const QUIET_IMAGES = 30
const LONGEST_WAIT = 1800

/**
 * THE IMPRINTS FOLLOWING WHAT LANDS: a texture tile, a streaming page of geometry. Either changes what a surface shows, and following it means drawing again the pages that
 * read it (`pageReads.ts`), so the imprints follow a stream of them once it has stopped and the view holds still (`QUIET_IMAGES`), where those images cost nothing anyone sees, or after
 * `LONGEST_WAIT` images of one that does not: one that never quite stops, the common case, would else have them captured image after image, 7.3 ms of an image on long-district once
 * the imprints drew at a pixel of their own. A view that moves has its new pages drawn from what has landed; what holds still costs nothing.
 * An imprint holds the coarse levels of its textures from its first capture (`captureGate`, `./frame.ts`), and what it drew from the parents of what it lacked until the stream stops.
 * Every stop is followed, however many a still view sees: a held image is exact, and what lands is owed to the pages that read it alone, so a
 * follow costs the captures of those pages and no more; a stream that never stops is a defect of the pool that feeds it, never hidden here.
 */
/** The follow of what lands after the `from` things that landed already, which the first captures show. */
export function createLandingFollow(from = 0) {
  let seen = from,
    followed = from,
    quiet = 0,
    waited = 0
  return joined({
    /** Whether things landed that the imprints have not followed yet: an image is still owed to them. */
    get waiting() {
      return seen !== followed
    },
    /** Called once an image with how many have landed so far, and whether the view moved: whether the imprints follow them now. */
    settled(landed: number, moving: boolean) {
      quiet = landed === seen && !moving ? quiet + 1 : 0
      seen = landed
      if (seen === followed) return false
      waited++
      if (quiet < QUIET_IMAGES && waited < LONGEST_WAIT) return false
      followed = seen
      quiet = waited = 0
      return true
    },
  })
}
