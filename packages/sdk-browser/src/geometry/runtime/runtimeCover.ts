/**
 * THE ROOT COVER OF A PRIMITIVE CUT AT RUN TIME (`runtimePrimitive.ts`), each cluster a page of
 * its own in no bundle: what a compiled mesh's ROOT PAGE holds (`compiler/pages/bundles.rs`) — its
 * roots, then whole groups, coarsest first, while they fit one root page —, packed as the cook packs
 * it, in root pages of `ROOT_PAGE_BYTES` at most (`PageRec.rootUnit`). A mesh that fits keeps every
 * page whatever the view, whole in the image of its join; a dense one its coarsest levels, its finer
 * pages streamed under the budget. Packed, a cover costs the root region its own bytes — a grain of
 * the root region holds one root page (`../pages/pool/placement.ts`) —, never a grain a page: a
 * content cut on one level, every cluster a root, takes as many root pages as its bytes fill.
 */
import type { PageRec } from '../selection/types.ts'
import { hasPage, pageAddress, paddedPageBytes } from '../rows/page/pageSlots.ts'

/** What a compiled mesh's ROOT PAGE holds at most — `ROOT_PAGE_BYTES` of pages resident and
 *  `ROOT_PAGE_CLUSTERS` clusters (`compiler/pages/bundles.rs`) —, which it keeps whatever the view
 *  by default (`alwaysResidentKib` 0: one root page).
 *  @internal Read by rootCover.test.ts. */
export const ROOT_PAGE_BYTES = 32 * 1024
const ROOT_PAGE_CLUSTERS = 64

/**
 * The pages of `pages` a run-time cut keeps whatever the view: its roots, whatever they weigh, then
 * whole groups — the clusters one group replaces (`PageRec.group`), at the level of the finest of
 * them —, coarsest first, while they fit one root page with the roots (`ROOT_PAGE_BYTES`,
 * `ROOT_PAGE_CLUSTERS`). The first group that does not fit ends the walk, so every group held
 * refines clusters held: the coarser groups all came before it.
 * @internal Read by rootCover.test.ts.
 */
export function runtimeRootPages(pages: readonly PageRec[]) {
  const held: PageRec[] = []
  const groups = new Map<number, { level: number; pages: PageRec[] }>()
  for (const page of pages) {
    if (!hasPage(page)) continue
    if (page.parentError == null) {
      held.push(page)
      continue
    }
    if (page.group == null) continue
    const group = groups.get(page.group) ?? { level: 0, pages: [] }
    groups.set(page.group, group)
    group.level = Math.max(group.level, page.level ?? 0)
    group.pages.push(page)
  }
  let bytes = 0
  for (const page of held) bytes += paddedPageBytes(page)
  const coarsest = [...groups].sort(([a, g], [b, h]) => h.level - g.level || a - b)
  for (const [, group] of coarsest) {
    let more = 0
    for (const page of group.pages) more += paddedPageBytes(page)
    const clusters = held.length + group.pages.length
    if (bytes + more > ROOT_PAGE_BYTES || clusters > ROOT_PAGE_CLUSTERS) break
    bytes += more
    for (const page of group.pages) held.push(page)
  }
  return held
}

/**
 * Each page of `records`' cover (`runtimeRootPages`) packed in a ROOT PAGE (`PageRec.rootUnit`), in
 * the cover's order: a page joins the root page being filled while it fits `ROOT_PAGE_BYTES`, else
 * opens the next — a page wider alone takes one of its own. A root page is named by the address of
 * its first page, which no other page takes (`../streaming/served.ts`), `#root` beside it: every
 * record of the primitive — another source of it, another material — packs its pages alike, at the
 * same offsets. Every root page but the last of a cover holds more than `ROOT_PAGE_BYTES` less its
 * widest page: a cover of `b` bytes, its pages `w` wide at most, fills ⌊b / (32 KiB − w)⌋ + 1 root
 * pages at most.
 */
export function packRuntimeCover(records: readonly PageRec[]) {
  let unit = '',
    filled = ROOT_PAGE_BYTES
  for (const page of runtimeRootPages(records)) {
    const bytes = paddedPageBytes(page)
    if (filled + bytes > ROOT_PAGE_BYTES) {
      unit = `${pageAddress(page)}#root`
      filled = 0
    }
    page.rootUnit = { unit, offset: filled }
    filled += bytes
  }
}
