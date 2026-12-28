// A static mesh made by code is cut once, with its coarser levels (`../../session/world/cuts.ts`),
// and keeps what a compiled mesh keeps whatever the view: its roots, then whole groups, coarsest
// first, while they fit one compiled root page, packed in it (`runtimeCover.ts`). A mesh that fits
// keeps every page — whole in the image of its join, so a mesh it replaces or a look it takes draws
// at the next frame (`../../session/world/replaceNextFrame.test.ts`, `restyleNextFrame.test.ts`), as
// the flat first cut drew it (#1606) —; a dense one keeps its coarsest levels alone, a root page's
// bytes, its finer pages streamed under the budget. Packed, a cover costs the root region its own
// bytes, never a grain a page: in a world that holds compiled root pages of 32 KiB, a grain of the
// region is 32 KiB wide, and a cover of 23 pages in 23 grains held 23 × 32 KiB. A content cut on one
// level, every cluster a root, takes as many root pages as its bytes fill, where it took one a page.
// Mutants: every cover page a root page of its own — the region of the mixed world past its bound —;
// the cover unbounded — the dense mesh held whole —; the pool's unit rule blind to the packing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { createWorldCuts } from '../../session/world/cuts.ts'
import {
  describePageSlots,
  paddedPageBytes,
  pageAddress,
} from '../../geometry/rows/page/pageSlots.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import {
  packRuntimeCover,
  ROOT_PAGE_BYTES,
  runtimeRootPages,
} from '../../geometry/runtime/runtimeCover.ts'
import { rootRegionOf } from './rootCover.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** The records of the one cut of a mesh of `shape` worn with `paint`, as the session reads them —
 *  its address and resident bytes, its error band and its group links —, its cover packed as
 *  `createPageRecords` packs it; and the cuts the world made. */
async function cutOnce(shape: Geometry, paint: Material = material.meshStandard()) {
  const cuts = createWorldCuts()
  const mesh = object.mesh(shape, paint)
  const landed = new Promise<void>((resolve) => shape._listeners.subscribe(() => resolve()))
  let cut = (await cuts.of(mesh))!
  if (cut.standIn !== undefined) {
    // A dense shape wears its quick cut first: its own is the one read here (#1606).
    await landed
    cut = (await cuts.of(mesh))!
  }
  const records = cut.runtime.primitive.pages.map(
    (page) =>
      ({
        url: page.url,
        geometryPage: page.geometry,
        parentError: page.parentError ?? null,
        group: page.group ?? null,
        source: page.source ?? null,
        level: page.level,
      }) as unknown as PageRec,
  )
  packRuntimeCover(records)
  const cutsMade = cuts.counts.cuts
  cuts.dispose()
  return { records, cutsMade }
}

/** The root pages `records` are packed in. */
const unitsOf = (records: readonly PageRec[]) =>
  new Set(records.flatMap((page) => page.rootUnit?.unit ?? []))

test('a small static mesh made by code keeps every page of its one cut, in one root page', async () => {
  const { records, cutsMade } = await cutOnce(geometry.sphere(1, 16, 8))
  assert.equal(cutsMade, 1, 'cut once')
  assert.ok(
    records.some((page) => page.parentError !== null),
    'cut with its coarser levels',
  )
  assert.deepEqual(new Set(runtimeRootPages(records)), new Set(records), 'every page held')
  assert.ok(
    records.every((page) => page.rootUnit),
    'each packed',
  )
  assert.equal(unitsOf(records).size, 1, 'in one root page')
})

test('a dense static mesh made by code keeps its roots and its coarsest groups, one root page of them: the finer pages streamed', async () => {
  const { records, cutsMade } = await cutOnce(geometry.sphere(1, 192, 96))
  assert.equal(cutsMade, 1, 'cut once')
  const held = runtimeRootPages(records)
  const kept = new Set(held)
  const roots = records.filter((page) => page.parentError === null)
  assert.ok(
    roots.every((page) => kept.has(page)),
    'its roots held',
  )
  assert.ok(held.length > roots.length, 'its coarsest groups beside them')
  assert.ok(held.length < records.length / 4, `its finer pages streamed: ${held.length} held`)
  const bytes = held.reduce((sum, page) => sum + paddedPageBytes(page), 0)
  assert.ok(bytes <= ROOT_PAGE_BYTES, `one root page's bytes at most: ${bytes}`)
  assert.equal(unitsOf(records).size, 1, 'packed in one root page')
  assert.ok(
    records.every((page) => !!page.rootUnit === kept.has(page)),
    'the streamed ones packed in none',
  )
  // The finer pages are read by streaming pages, as a compiled mesh's: one each, a mesh a page
  // reads up close took thousands of installs (#1606).
  const finer = records.filter((page) => !kept.has(page))
  const total = finer.reduce((sum, page) => sum + paddedPageBytes(page), 0)
  const names = [...new Set(finer.map((page) => page.streamUnit!.unit))]
  assert.ok(names.length <= (2 * total) / ROOT_PAGE_BYTES + 1, `${names.length} streaming pages`)
  // No streaming page waits on one that waits on it: no page's parent lies in a later one.
  const rank = new Map<string, number>()
  const level = (group: number | null | undefined) =>
    maxOf(records.filter((page) => page.group === group).map((page) => page.level ?? 0))
  for (const page of [...finer].sort(
    (a, b) => level(b.group) - level(a.group) || a.group! - b.group!,
  ))
    if (!rank.has(page.streamUnit!.unit)) rank.set(page.streamUnit!.unit, rank.size)
  for (const page of finer)
    for (const parent of finer)
      if (parent.source === page.group)
        assert.ok(rank.get(parent.streamUnit!.unit)! <= rank.get(page.streamUnit!.unit)!)
  // Every group held refines clusters held: what it makes in place of the clusters it replaces is
  // held — the cut reaches every page held with nothing to load.
  for (const page of held) {
    if (page.parentError === null) continue
    const made = records.filter((other) => other.source === page.group)
    assert.ok(made.length > 0 && made.every((other) => kept.has(other)), 'what it refines held')
  }
})

/** `count` root pages of a compiled scene, each a bundle of four pages of 8 KiB filling its 32 KiB,
 *  as the cook lays them (`compiler/pages/bundles.rs`). */
function compiledRootPages(count: number) {
  const pages: PageRec[] = []
  for (let bundle = 0; bundle < count; bundle++)
    for (let k = 0; k < 4; k++)
      pages.push({
        url: `compiled/${bundle}/${k}`,
        geometryPage: {
          url: `compiled/${bundle}/${k}`,
          residentBytes: 8192,
          residentOffset: k * 8192,
        },
        streamUrl: `compiled/${bundle}`,
        streamOffset: k * 8192,
        pinned: true,
        parentError: null,
      } as unknown as PageRec)
  return pages
}

/** The bytes of the root region a world of `pages` asks once it holds every root page, `cover` the
 *  addresses of its root cover (`rootRegionOf`): its grains, each as wide as its widest root page. */
function regionOf(pages: readonly PageRec[], cover: ReadonlySet<string>) {
  const { most, bytes } = rootRegionOf(describePageSlots(pages), cover, cover)
  return { grains: most, width: bytes, bytes: most * bytes }
}

/** What a content's cover asks of the root region at most: ⌊b / (32 KiB − w)⌋ + 1 root pages, `b`
 *  its bytes and `w` its widest page (`packRuntimeCover`). */
function coverBound(records: readonly PageRec[]) {
  const cover = records.filter((page) => page.rootUnit)
  const bytes = cover.reduce((sum, page) => sum + paddedPageBytes(page), 0),
    widest = maxOf(cover.map(paddedPageBytes))
  return Math.floor(bytes / (ROOT_PAGE_BYTES - widest)) + 1
}

test('the root region holds each content made by code in the root pages its cover fills, beside the compiled ones: its own bytes, never a grain a page', async () => {
  const blended = () => material.meshStandard({ transparent: true, opacity: 0.5 })
  const contents = await Promise.all([
    cutOnce(geometry.box(1, 1, 1)),
    cutOnce(geometry.sphere(1, 16, 8)),
    cutOnce(geometry.sphere(1, 32, 16)),
    cutOnce(geometry.sphere(1, 64, 32)),
    cutOnce(geometry.sphere(1, 192, 96)),
    // Cut on one level: every cluster a root, every page in its cover.
    cutOnce(geometry.sphere(1, 64, 32), blended()),
    cutOnce(geometry.sphere(1, 192, 96), blended()),
  ])
  const made = contents.flatMap(({ records }) => records)
  const coverOf = (pages: readonly PageRec[]) =>
    new Set(pages.filter((page) => page.rootUnit || page.pinned).map(pageAddress))
  const bound = contents.reduce((sum, { records }) => sum + coverBound(records), 0)
  const coverPages = made.filter((page) => page.rootUnit).length
  // Made by code alone: a grain as wide as the widest root page it packed.
  const alone = regionOf(made, coverOf(made))
  assert.ok(alone.width <= ROOT_PAGE_BYTES, `a grain ${alone.width} bytes`)
  assert.ok(alone.grains <= bound, `${alone.grains} root pages, ${bound} at most`)
  assert.ok(alone.grains < coverPages / 8, `${alone.grains} root pages for ${coverPages} pages`)
  // Beside a compiled scene's root pages of 32 KiB, the grain theirs.
  const compiled = compiledRootPages(3)
  const mixed = [...compiled, ...made]
  const both = regionOf(mixed, coverOf(mixed))
  assert.equal(both.width, ROOT_PAGE_BYTES, 'a grain of a compiled root page')
  assert.ok(
    both.bytes <= (bound + 3) * ROOT_PAGE_BYTES,
    `${both.bytes} bytes, ${(bound + 3) * ROOT_PAGE_BYTES} at most`,
  )
  // The content cut on one level fills root pages by its bytes, not one a page.
  const [flat] = contents.slice(-1).map(({ records }) => records)
  assert.ok(
    unitsOf(flat).size <= coverBound(flat) && unitsOf(flat).size < flat.length / 8,
    `${unitsOf(flat).size} root pages for its ${flat.length} pages`,
  )
})

// The streaming slots are as wide as the widest streaming page (`describePageSlots`, `pageBytes`,
// `../../session/memory/pools.ts`): a root page of a run-time cut takes a root grain, never a slot,
// so it widens them by its own page alone — what that page did as a root of its own. The finer pages
// of a world made by code are packed in streaming pages no wider (`PageRec.streamUnit`), which its
// budget holds as many pages in as in slots of the widest page, but one; a compiled scene's are
// read as they were, its root pages among them. Mutant: a packed root page widens the slots to its
// whole width — some 23 times a page in a world made by code.
test('a root page packed of a run-time cover widens no streaming slot past its own pages', async () => {
  const { records } = await cutOnce(geometry.sphere(1, 192, 96))
  const cover = records.filter((page) => page.rootUnit)
  const widest = maxOf(cover.map(paddedPageBytes))
  assert.equal(describePageSlots(cover).pageBytes, widest, 'slots of its widest page')
  const finer = records.filter((page) => page.streamUnit)
  const { pageBytes } = describePageSlots(records)
  assert.ok(pageBytes <= ROOT_PAGE_BYTES, 'a streaming page a slot')
  const slots = new Set(finer.map((page) => page.streamUnit!.unit)).size
  const alone = finer.length * maxOf(finer.map(paddedPageBytes))
  assert.ok((slots - 1) * pageBytes <= alone, 'no more bytes than a slot a page')
  const compiled = compiledRootPages(2)
  assert.equal(
    describePageSlots([...compiled, ...records]).pageBytes,
    describePageSlots(compiled).pageBytes,
    "a compiled scene's slots as its own pages make them",
  )
  assert.equal(describePageSlots(compiled).pageBytes, ROOT_PAGE_BYTES, 'its root pages among them')
})
