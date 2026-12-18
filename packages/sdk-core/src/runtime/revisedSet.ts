/**
 * A set that counts the changes of its members (`revision`): one more at each member added that it
 * did not hold, each one deleted that it held, and each clear of a set that held any. A reader that
 * walked it at a revision knows in O(1) whether it holds the same members since — what a world's
 * meshes and models are kept in (`sdk-browser/src/session/world/members.ts`), and the grass's
 * undersides read them by (`undersideObjects.ts`).
 */
export class RevisedSet<T> extends Set<T> {
  /** How many times its members changed. */
  revision = 0
  override add(value: T) {
    const size = this.size
    super.add(value)
    if (this.size !== size) this.revision++
    return this
  }
  override delete(value: T) {
    if (!super.delete(value)) return false
    this.revision++
    return true
  }
  override clear() {
    if (!this.size) return
    super.clear()
    this.revision++
  }
}
