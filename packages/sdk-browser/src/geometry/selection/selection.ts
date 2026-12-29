/**
 * Camera-independent minimal complete cover: the clusters no other cluster replaces.
 *
 * One cluster serves every instance that places it, so the cover holds it once. `keyOf` says what
 * "once" means for the caller — the page url by default, the pool address for an engine whose
 * slots are addressed by it (`../rows/page/pageSlots.ts`), because two different clusters may well share
 * one content-addressed index page and deduplicating them would drop one out of the cover. The
 * placements of a primitive share its page list, read once: O(pages of the primitives) (#1606).
 */
export function rootCoverage<T extends { url: string; parentError?: number | null }>(
  roots: ReadonlyArray<{ pages: T[] }>,
  keyOf: (page: T) => string = (page) => page.url,
): T[] {
  const unique = new Map<string, T>(),
    read = new Set<T[]>()
  for (const root of roots) {
    if (read.has(root.pages)) continue
    read.add(root.pages)
    let found = 0
    for (const page of root.pages)
      if (page.parentError == null) {
        unique.set(keyOf(page), page)
        found++
      }
    if (!found) throw new Error('INVALID_ROOT_COVERAGE')
  }
  return [...unique.values()]
}
