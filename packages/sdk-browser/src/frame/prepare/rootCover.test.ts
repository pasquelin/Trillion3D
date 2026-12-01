// A static mesh made by code is cut once, with its coarser levels (`../../session/world/cuts.ts`),
// and keeps what a compiled mesh keeps whatever the view: its roots, then whole groups, coarsest
// first, while they fit one compiled root page (`runtimeRootPages`). A mesh that fits keeps every
// page — whole in the image of its join, so a mesh it replaces or a look it takes draws at the next
// frame (`../../session/world/replaceNextFrame.test.ts`, `restyleNextFrame.test.ts`), as the flat
// first cut drew it (#1606) —; a dense one keeps its coarsest levels alone, a root page's bytes, its
// finer pages streamed under the budget: never the whole mesh in the region no budget pays for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { createWorldCuts } from '../../session/world/cuts.ts'
import { paddedPageBytes } from '../../geometry/rows/page/pageSlots.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { runtimeRootPages } from './rootCover.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A compiled root page's bytes (`compiler/pages/bundles.rs`, `ROOT_PAGE_BYTES`). */
const ROOT_PAGE_BYTES = 32 * 1024

/** The records of the one cut of a mesh of `shape`, as the session reads them: what decides its
 *  root pages — its address and resident bytes, its error band and its group links. */
async function cutOnce(shape: Geometry) {
  const cuts = createWorldCuts()
  const cut = (await cuts.of(object.mesh(shape, material.meshStandard())))!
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
  const cutsMade = cuts.counts.cuts
  cuts.dispose()
  return { records, cutsMade }
}

test('a small static mesh made by code keeps every page of its one cut whatever the view', async () => {
  const { records, cutsMade } = await cutOnce(geometry.sphere(1, 16, 8))
  assert.equal(cutsMade, 1, 'cut once')
  assert.ok(
    records.some((page) => page.parentError !== null),
    'cut with its coarser levels',
  )
  assert.deepEqual(new Set(runtimeRootPages(records)), new Set(records), 'every page held')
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
  // Every group held refines clusters held: what it makes in place of the clusters it replaces is
  // held — the cut reaches every page held with nothing to load.
  for (const page of held) {
    if (page.parentError === null) continue
    const made = records.filter((other) => other.source === page.group)
    assert.ok(made.length > 0 && made.every((other) => kept.has(other)), 'what it refines held')
  }
})
