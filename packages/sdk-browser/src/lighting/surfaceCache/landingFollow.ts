import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
/** The images of a view that holds still without anything new landing before the stream counts as stopped, and the longest the cards wait for that. */
const QUIET_IMAGES = 30
const LONGEST_WAIT = 1800
/** The times the cards follow what lands while the view holds still: each draws what the last landed and asks the level under it, a dozen levels from the coarsest of a mesh to its
 *  finest, and a slow load comes in many bursts. Past them what lands is taken to be asked by what the pool cannot hold together, each batch's pages making room for the next's: the
 *  cards stay as they are until the view moves, and then follow them once. */
const FOLLOWS_OF_A_STILL_VIEW = 64

/**
 * THE CARDS FOLLOWING WHAT LANDS: a texture tile, a streaming page of geometry. Either changes what a surface shows, and following it means drawing the pages again in the
 * refresh's smaller batches, so the cards follow a stream of them once it has stopped and the view holds still (`QUIET_IMAGES`), where those images cost nothing anyone sees, or after
 * `LONGEST_WAIT` images of one that does not: one that never quite stops, the common case, would else have them captured image after image, 7.3 ms of an image on long-district once
 * the cards drew at a pixel of their own. A view that moves has its new pages drawn from what has landed. The reference recaptures for ever whatever holds still; here what holds still costs nothing.
 * A card holds the coarse levels of its textures from its first capture (`captureGate`, `./frame.ts`), and what it drew from the parents of what it lacked until the stream stops.
 */
export function createLandingFollow() {
  let seen = 0,
    followed = 0,
    quiet = 0,
    waited = 0,
    follows = 0,
    skipped = false
  return joined({
    /** Whether things landed that the cards have not followed yet: an image is still owed to them. */
    get waiting() {
      return seen !== followed
    },
    /** Called once an image with how many have landed so far, and whether the view moved: whether the cards follow them now. */
    settled(landed: number, moving: boolean) {
      quiet = landed === seen && !moving ? quiet + 1 : 0
      seen = landed
      if (moving) {
        follows = 0
        if (skipped) {
          skipped = false
          followed = seen
          quiet = waited = 0
          return true
        }
      }
      if (seen === followed) return false
      waited++
      if (quiet < QUIET_IMAGES && waited < LONGEST_WAIT) return false
      followed = seen
      quiet = waited = 0
      skipped = ++follows > FOLLOWS_OF_A_STILL_VIEW
      return !skipped
    },
  })
}
