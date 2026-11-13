/**
 * THE ANIMATORS PLAYING ON A PAGE — its mixers, its sequences — as a world's loop walks them, in
 * the order they began to play: each held by its root, as a mesh holds its anim instance (a table
 * keyed weakly by the root), the list naming each only weakly. An animator lives as long as its
 * root does, however the page holds it — a mixer a page plays and forgets plays on while its model
 * is in a scene —, and a root nothing holds any more, a closed world's scene let go, takes its
 * animators with it, wherever they were playing: no list of the page keeps a closed world's scene.
 * A walk copies the live ones (`copyInto`), the list dropping those collected as it does; nothing
 * is made at a walk.
 */
export function rootHeldList<T extends { readonly root: object }>() {
  const byRoot = new WeakMap<object, Set<T>>()
  const listed: WeakRef<T>[] = []
  return {
    /** How many are listed, some perhaps collected since the last walk. */
    get size() {
      return listed.length
    },
    /** `item` listed after the others, held by its root. */
    add(item: T) {
      let held = byRoot.get(item.root)
      if (!held) byRoot.set(item.root, (held = new Set()))
      if (held.has(item)) return
      held.add(item)
      listed.push(new WeakRef(item))
    },
    /** `item` out of the list and let go by its root; the others keep their order. */
    delete(item: T) {
      if (!byRoot.get(item.root)?.delete(item)) return
      const at = listed.findIndex((ref) => ref.deref() === item)
      listed.copyWithin(at, at + 1)
      listed.pop()
    },
    /** Whether `item` is listed. */
    has: (item: T) => !!byRoot.get(item.root)?.has(item),
    /** Those listed on `root`, in the order they began to play; none for a root with none. */
    on: (root: object): ReadonlySet<T> | undefined => byRoot.get(root),
    /** Writes the live ones into `into` from `at`, in order, dropping from the list those
     *  collected: the index past the last written. */
    copyInto(into: (T | undefined)[], at: number) {
      let kept = 0
      for (let i = 0; i < listed.length; i++) {
        const item = listed[i].deref()
        if (!item) continue
        listed[kept++] = listed[i]
        into[at++] = item
      }
      listed.length = kept
      return at
    },
  }
}
