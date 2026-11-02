/** The images without a new texture tile before the tiles count as settled, and the longest the cards wait for that. */
const QUIET_IMAGES = 30
const LONGEST_WAIT = 600

/**
 * THE CARDS FOLLOWING THE TEXTURE TILES. A tile that lands changes what a surface shows, and following it means capturing every page
 * again, so the cards follow a stream of tiles once it has stopped (`QUIET_IMAGES`), or after `LONGEST_WAIT` images of one that does not:
 * one that never quite stops, the common case of a view that holds still, would else have the cache captured again image after image.
 * A card holds the coarse levels of its textures from its first capture (`captureGate`, `./frame.ts`).
 */
export function createTileFollow() {
  let seen = 0,
    followed = 0,
    quiet = 0,
    waited = 0
  return {
    /** Whether tiles landed that the cards have not followed yet: an image is still owed to them. */
    get waiting() {
      return seen !== followed
    },
    /** Called once an image with the tiles served so far: whether the cards follow them now. */
    settled(served: number) {
      quiet = served === seen ? quiet + 1 : 0
      seen = served
      if (seen === followed) return false
      waited++
      if (quiet < QUIET_IMAGES && waited < LONGEST_WAIT) return false
      followed = seen
      quiet = waited = 0
      return true
    },
  }
}
