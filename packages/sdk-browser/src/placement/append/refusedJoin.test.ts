// A join refused once the catalogue took its records — the pool refused, or the host gave no bytes
// for its cover (`joinCatalogued`) — lets them go for good (`leaveCatalogue`): the census, which
// counted them in as the catalogue took them, counts them out, so that the classes they drew under
// can be let go. Where they stayed counted, every refused join held its classes for the session's
// life. The primitive a refused join brought leaves the manifest (`leavePrimitive`): asked again,
// the join brings it anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { triangleGeometry } from '../../session/engine/pagesEngineScenes.fixture.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { drawSourceOf } from '../../geometry/selection/drawSource.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** A source of one row worn with `surface`, bringing the primitive `fresh`, joins `rt` and is
 *  refused: the host gives no bytes for its cover. */
async function refusedJoin(rt: WebgpuPagesRuntime, surface: ReturnType<typeof G.basicSurface>) {
  const rows = createPlacementRows(1)
  rows.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  rows.live[0] = 1
  const source = drawSourceOf(G.mesh(triangleGeometry(), surface), {
    meshes: 8,
    primitives: 0,
    placements: rows,
  })
  const refused = await addWebgpuPlacements(rt, source, primitive(8, 'fresh'))
  assert.equal(refused, 'the host gave no bytes for the pages of its cover')
}

test('a join refused once the catalogue took its records lets them go, their surface out of the census', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    // The host has no bytes for any page: the cover of the primitive it brings is never read.
    rt.services.hasBytes = () => false
    const surface = G.basicSurface({ color: 0x0000ff, side: G.DOUBLE_SIDE })
    await refusedJoin(rt, surface)
    const records = rt.setup.allPages.filter((rec) => rec.url.includes('fresh'))
    assert.ok(records.length > 0, 'taken by the catalogue')
    assert.ok(
      records.every((rec) => rec.left),
      'let go for good',
    )
    assert.ok(
      ![...rt.vis.shadeCensus!.surfaces].includes(surface),
      'their surface out of the census',
    )
    assert.ok(
      records.every((rec) => rec.material === surfaceOf([]) && rec.drawSource === undefined),
      'each wears no material and names no source, both let go',
    )
  } finally {
    world.dispose()
  }
})

// The pages the refused join brought leave the cover, its list, the pool and the streamer's
// catalogue as a released source's do (`letRefusedPagesGo`): the cover it grew took no holder, and
// what the session opened with stays as it was.
test('a join refused once the catalogue took its records lets the pages it brought go', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    rt.services.hasBytes = () => false
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    const [opened] = rt.layout.selectionRoots[0].pages
    const holders = (rec: typeof opened) => setup.bootstrapKey[setup.tracking.keyOf(rec)]
    await refusedJoin(rt, G.basicSurface({ color: 0x00ffff, side: G.DOUBLE_SIDE }))
    const [page] = setup.allPages.filter((rec) => rec.url === 'fresh')
    assert.ok(!setup.coverUrls.has('fresh') && !setup.rootUrls.has('fresh'), 'out of the cover')
    assert.ok(
      !setup.bootstrap.some((rec) => rec.url === 'fresh'),
      "out of the cover's list, which the host retains",
    )
    assert.equal(holders(page), 0, 'no holder taken where none was given')
    assert.deepEqual(forgotten, ['fresh'], "out of the streamer's catalogue")
    assert.ok(!setup.sourceBytes.has('fresh') && !page.array, 'no byte of it held')
    // What the session opened with draws as before.
    assert.ok(setup.coverUrls.has(opened.url) && holders(opened) === 1)
    assert.ok(setup.bootstrap.includes(opened))
  } finally {
    world.dispose()
  }
})

test('a join refused lets the primitive it brought leave the manifest: asked again, it joins', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const opened = [...rt.context.metadata.primitives]
    const hasBytes = rt.services.hasBytes
    rt.services.hasBytes = () => false
    await refusedJoin(rt, G.basicSurface({ color: 0xff00ff, side: G.DOUBLE_SIDE }))
    assert.deepEqual(rt.context.metadata.primitives, opened, 'out of the manifest')
    assert.equal(rt.setup.collector.primitiveOf({ meshes: 8 }), undefined, 'found no more')
    // The host has the bytes now: the same ranks join, from pages of their own.
    rt.services.hasBytes = hasBytes
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    assert.equal((await world.join(1, primitive(8, 'again'))).refused, undefined, 'it joins')
  } finally {
    world.dispose()
  }
})
