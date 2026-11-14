/**
 * `key` made the one asked last of `kept`, given `value`: past `bound` entries, the one asked
 * longest ago goes, handed to `gone` — a cache of what was asked last, in the order of the asks,
 * one entry per key. Returns `value`.
 */
export function askedLast<K, V>(
  kept: Map<K, V>,
  key: K,
  value: V,
  bound: number,
  gone?: (key: K, value: V) => void,
) {
  kept.delete(key)
  kept.set(key, value)
  if (kept.size > bound) {
    const [oldest, was] = kept.entries().next().value!
    kept.delete(oldest)
    gone?.(oldest, was)
  }
  return value
}
