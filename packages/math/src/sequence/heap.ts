/** A heap's items, its order, and how an item is put at a place, told its place. */
type Heap<T> = { items: T[]; before: (a: T, b: T) => boolean; put: (item: T, at: number) => void }

/** The item at `at` of `heap` climbs while it leaves before its parent. */
function up<T>({ items, before, put }: Heap<T>, at: number) {
  const item = items[at]
  for (let parent = (at - 1) >> 1; at > 0 && before(item, items[parent]); parent = (at - 1) >> 1) {
    put(items[parent], at)
    at = parent
  }
  put(item, at)
}

/** The item at `at` of `heap` sinks while a child leaves before it. */
function down<T>({ items, before, put }: Heap<T>, at: number) {
  const item = items[at],
    n = items.length
  for (let child = 2 * at + 1; child < n; child = 2 * at + 1) {
    if (child + 1 < n && before(items[child + 1], items[child])) child++
    if (!before(items[child], item)) break
    put(items[child], at)
    at = child
  }
  put(item, at)
}

/**
 * THE ONE HEAP: a binary min-heap of `T` in the order `before` gives, each item's place told to
 * `placed` as it moves, so an item that keeps its place is taken out, or settles again once its key
 * changed, in O(log n) wherever it stands. The streamer's jobs (`sdk-browser/src/streaming/
 * queueOrder.ts`), the host caches' entries (`cacheEntries.ts`), the failed reads' waits
 * (`failures.ts`), the places a search of the queue visits and the impostor roots waiting on the view (`sdk-core/src/impostor/
 * watch.ts`) are all this heap; a list of indices sorted in place by their keys is its form over typed arrays
 * (`sortIndicesByKey`). Items let go as a counter that only grows passes their key — the surface cache's answers
 * held under the eyes' odometer — are the monotone expiry queue's (`expiryQueue.ts`): its buckets hold and let go
 * of one in a few writes, and a reading walks what it passes, not a heap's log n an item.
 */
export function createHeap<T>(
  before: (a: T, b: T) => boolean,
  placed: (item: T, at: number) => void = () => {},
) {
  const items: T[] = []
  const heap: Heap<T> = {
    items,
    before,
    put(item, at) {
      items[at] = item
      placed(item, at)
    },
  }
  /** The item at `at` changed its key, or took another's place: it climbs or sinks to its own. */
  const settle = (at: number) => {
    if (at > 0 && before(items[at], items[(at - 1) >> 1])) up(heap, at)
    else down(heap, at)
  }
  // A data field kept up to date, never an accessor: one would make the object a dictionary.
  const api = {
    /** The items in heap order: the first at 0, each parent before its children. */
    items: items as readonly T[],
    /** How many items it holds. */
    size: 0,
    push(item: T) {
      api.size = items.push(item)
      up(heap, items.length - 1)
    },
    /** Takes out the item at `at`, the first by default: it, or `undefined` past the heap. */
    take(at = 0) {
      if (at >= items.length) return undefined
      const item = items[at],
        last = items.pop()!
      api.size = items.length
      if (at < items.length) {
        heap.put(last, at)
        settle(at)
      }
      return item
    },
    settle,
    clear() {
      items.length = api.size = 0
    },
  }
  return api
}

/** The index at `at` of the heap `list` (its first `count`, the greatest key at the top) sinks while a child's key
 *  passes its own (`sortIndicesByKey`). */
function sinkIndex(list: Int32Array, at: number, count: number, keys: ArrayLike<number>) {
  const index = list[at]
  for (let child = 2 * at + 1; child < count; child = 2 * at + 1) {
    if (child + 1 < count && keys[list[child]] < keys[list[child + 1]]) child++
    if (!(keys[index] < keys[list[child]])) break
    list[at] = list[child]
    at = child
  }
  list[at] = index
}

/** Sorts the first `count` indices of `list` by their `keys`, the least first, in place: the heap over a typed
 *  array, `count · log₂ count` steps at most, nothing allocated, past `count` untouched. Indices of one key come in no
 *  set order. The surface cache's adds and removes in the order their placements were made
 *  (`sdk-core/src/lighting/surfaceCache/placementCull.ts`). */
export function sortIndicesByKey(list: Int32Array, count: number, keys: ArrayLike<number>) {
  for (let at = (count >> 1) - 1; at >= 0; at--) sinkIndex(list, at, count, keys)
  for (let end = count - 1; end > 0; end--) {
    const top = list[0]
    list[0] = list[end]
    list[end] = top
    sinkIndex(list, 0, end, keys)
  }
}
