import type { Joined } from './cells.ts'

/**
 * The placements of a group waiting to be placed, in the order they joined or last moved: a list
 * linked through their records. Under a parent that turns all of them move to the back each frame,
 * which here writes a few fields, hashing nothing and allocating nothing.
 */
export class Waiting {
  first: Joined | null = null
  last: Joined | null = null
  size = 0

  /** `joined` waits, after the others. */
  push(joined: Joined) {
    joined.before = this.last
    if (this.last) this.last.after = joined
    else this.first = joined
    this.last = joined
    this.size++
  }

  /** `joined` waits, before the others. */
  unshift(joined: Joined) {
    joined.after = this.first
    if (this.first) this.first.before = joined
    else this.last = joined
    this.first = joined
    this.size++
  }

  /** `joined` no longer waits, if it did. */
  remove(joined: Joined) {
    const { before, after } = joined
    if (!before && !after && this.first !== joined) return
    if (before) before.after = after
    else this.first = after
    if (after) after.before = before
    else this.last = before
    joined.before = joined.after = null
    this.size--
  }

  /** `joined` waits after the others, whether it waited or not. */
  toBack(joined: Joined) {
    if (joined === this.last) return
    this.remove(joined)
    this.push(joined)
  }
}
