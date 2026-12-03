/**
 * A list of values held weakly, which a walk reads (`each`): a value collected leaves one dead
 * reference, pruned at each walk and as one is added once the list has doubled since its last
 * pruning — so it holds at most twice what lived then, whatever comes and goes between two walks:
 * a cost a value's add keeps small.
 * `add` answers the value's reference, which `delete` takes out.
 */
export function createWeakList<T extends object>() {
  const refs = new Set<WeakRef<T>>()
  let pruned = 0
  const prune = () => {
    for (const ref of refs) if (!ref.deref()) refs.delete(ref)
    pruned = refs.size
  }
  return {
    add(value: T) {
      const ref = new WeakRef(value)
      refs.add(ref)
      if (refs.size > 2 * pruned) prune()
      return ref
    },
    delete: (ref: WeakRef<T>) => void refs.delete(ref),
    /** Calls `visit` on each value still alive, the dead pruned as met. */
    each(visit: (value: T) => void) {
      for (const ref of refs) {
        const value = ref.deref()
        if (value) visit(value)
        else refs.delete(ref)
      }
      pruned = refs.size
    },
  }
}

/** A list of values held weakly (`createWeakList`). */
export type WeakList<T extends object> = ReturnType<typeof createWeakList<T>>
