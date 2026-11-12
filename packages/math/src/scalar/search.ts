/** Binary searches over an integer range `[low, high]` for the edge of a monotone predicate. */

/** The last index of `[low, high]` where `holds` — true up to some index, false after — is true,
 *  `low` when none is (or the range is empty, `high <= low`): `holds(low)` is never asked. The
 *  bounds are safe integers. The midpoint rounds up and is taken from `lo`,
 *  `lo + ceil((hi − lo) / 2)`, never from the sum `lo + hi`, which rounds past 2^53: it lies in
 *  `(lo, hi]`, so every step shrinks the range. */
export function lastTrue(low: number, high: number, holds: (index: number) => boolean) {
  let lo = low,
    hi = high
  while (lo < hi) {
    const mid = lo + Math.ceil((hi - lo) / 2)
    if (holds(mid)) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The last index of `sorted`, increasing, whose value is at most `value`, 0 when none is: the
 *  search of `lastTrue` over an array, with no closure. */
export function lastAtMost(sorted: ArrayLike<number>, value: number) {
  let lo = 0,
    hi = sorted.length - 1
  while (lo < hi) {
    const mid = lo + Math.ceil((hi - lo) / 2)
    if (sorted[mid] <= value) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The buckets of a sorted array over the values `[0, span)`: bucket `b` holds `lastAtMost(sorted,
 *  b << shift)`, the answer for the first value of the `2^shift` values it covers. The answer for
 *  any value of the bucket lies at or past it (`lastAtMostIn`). One pass over the array and the
 *  buckets, no search; an empty array has the answer 0 throughout. */
export function bucketsOf(sorted: ArrayLike<number>, span: number, shift: number) {
  const buckets = new Int32Array(Math.ceil(span / 2 ** shift))
  for (let b = 0, at = 0; b < buckets.length; b++) {
    const start = b * 2 ** shift
    while (at + 1 < sorted.length && sorted[at + 1] <= start) at++
    buckets[b] = at
  }
  return buckets
}

/** `lastAtMost(sorted, value)` for a value in `[0, span)` of `buckets = bucketsOf(sorted, span,
 *  shift)`: one read, then a scan over the entries whose value lies in the bucket's own range
 *  — a few, when the entries spread over the values. */
export function lastAtMostIn(
  sorted: ArrayLike<number>,
  buckets: Int32Array,
  shift: number,
  value: number,
) {
  let at = buckets[value >> shift]
  while (at + 1 < sorted.length && sorted[at + 1] <= value) at++
  return at
}
