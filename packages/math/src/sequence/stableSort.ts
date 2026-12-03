/** Items a run holds before the merges: sorted by insertion, cheaper than merging so short a run. */
const RUN = 16

/** A list sorted by index: an array, or a typed array. */
type Sortable<T> = { [index: number]: T }

/**
 * Sorts `list[0, count)` by `compare` in place and stable — two items `compare` finds equal (or
 * NaN apart) keep their order —: the order `Array.prototype.sort` gives for any consistent
 * `compare`. Runs of `RUN` sorted by insertion, then merged bottom-up through `scratch`, which the
 * caller keeps: grown to `count` once, a sort allocates nothing more, where the built-in makes its
 * work arrays at every call. `scratch` keeps the items of past sorts: a sort past `RUN` writes its
 * own over `[0, count)`, a shorter one writes none, so items stay there however many sorts follow —
 * a caller that lets its items go empties it. A typed `list` sorts through a typed `scratch`
 * that holds `count` items already, which a typed array cannot grow to.
 */
export function sortStable<T>(
  list: Sortable<T>,
  count: number,
  compare: (a: T, b: T) => number,
  scratch: Sortable<T>,
) {
  for (let start = 0; start < count; start += RUN)
    insertionSort(list, start, Math.min(start + RUN, count), compare)
  let from = list,
    to = scratch
  for (let width = RUN; width < count; width *= 2) {
    for (let lo = 0; lo < count; lo += 2 * width)
      merge(from, to, lo, Math.min(lo + width, count), Math.min(lo + 2 * width, count), compare)
    const swap = from
    from = to
    to = swap
  }
  if (from !== list) for (let i = 0; i < count; i++) list[i] = from[i]
}

/** `list[start, end)` sorted in place, an item moved only past those strictly after it. */
function insertionSort<T>(
  list: Sortable<T>,
  start: number,
  end: number,
  compare: (a: T, b: T) => number,
) {
  for (let i = start + 1; i < end; i++) {
    const item = list[i]
    let j = i - 1
    for (; j >= start && compare(item, list[j]) < 0; j--) list[j + 1] = list[j]
    list[j + 1] = item
  }
}

/** The sorted runs `from[lo, mid)` and `from[mid, hi)` merged into `to[lo, hi)`, the left one's
 *  item first between equals. */
function merge<T>(
  from: Sortable<T>,
  to: Sortable<T>,
  lo: number,
  mid: number,
  hi: number,
  compare: (a: T, b: T) => number,
) {
  let i = lo,
    j = mid,
    k = lo
  while (i < mid && j < hi) to[k++] = compare(from[j], from[i]) < 0 ? from[j++] : from[i++]
  while (i < mid) to[k++] = from[i++]
  while (j < hi) to[k++] = from[j++]
}
