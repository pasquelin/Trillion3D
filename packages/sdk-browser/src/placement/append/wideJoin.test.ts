// A page wider than the draw batches a session opened with joins it: the batches grow to it
// (`growCatalogue`, `drawCorners`), the bins made again for them once, the old ones retired
// (`followVisibleTables`). A world opens its session before its models load, on nothing: its batches
// held the format's 128-triangle cluster, and the first page of a city's 200 triangles refused the
// whole model ('a page wider than the draw batches') — no cell of it followed past its first view,
// no HLOD drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'
import {
  emptySession,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
} from './classMove.fixture.ts'
import { drawCorners, followVisibleTables } from '../../frame/render/visibleTables.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'

/** The triangles of the wide page: past the 128 of a cluster the batches of a session opened on
 *  nothing hold, within the 256 a visibility identifier addresses. */
const WIDE = 200
/** The indices of the wide page, its one triangle's corners again and again. */
const wideIndices = () => Uint32Array.from({ length: 3 * WIDE }, (_, at) => at % 3)

test('a page wider than the batches of a session opened on nothing joins it, the batches grown to it, and draws', async () => {
  const { rt } = await emptySession({}, undefined, { wide: wideIndices() })
  // A narrow source first: the session's first cut, and its bins, for the pages it holds then.
  const narrow = rowSource(surfaceOf())
  assert.equal(await addWebgpuPlacements(rt, narrow, primitive(7, 'held')), undefined, 'narrow')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length === 1 && still(rt))
  const before = rt.vis.gpuBins!
  assert.ok(before.perRow * before.corners < 3 * WIDE, 'batches narrower than the wide page')
  const wide = rowSource(surfaceOf(), 1, 8)
  const refused = await addWebgpuPlacements(rt, wide, primitive(8, 'wide', 0, WIDE))
  assert.equal(refused, undefined, 'the wide page taken')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length === 2 && still(rt))
  assert.ok(drawCorners(rt.setup.census) >= 3 * WIDE, 'the batches grown to it')
  const bins = rt.vis.gpuBins!
  assert.ok(bins.perRow * bins.corners >= 3 * WIDE, 'its batches launch every corner of it')
  const records = rt.setup.allPages.filter((rec) => rec.url === 'wide')
  assert.ok(records.length > 0 && records.every((rec) => !rec.left), 'its records held')
  assert.ok(rt.context.draws.includes(wide), 'drawn by the session')
})

test('the bins are made again once for a wider page, the old ones retired, kept while it stands', async () => {
  const { rt } = await movingSession([rowSource(surfaceOf())])
  const device = rt.gpu.device!
  const before = rt.vis.gpuBins!
  let freed = 0
  const dispose = before.dispose
  before.dispose = () => {
    freed++
    dispose()
  }
  followVisibleTables(rt, device)
  assert.equal(rt.vis.gpuBins, before, 'kept while nothing grew')
  // What a page of `WIDE` triangles joining leaves the catalogue (`growCatalogue`).
  rt.setup.census.maxCorners = 3 * WIDE
  followVisibleTables(rt, device)
  const grown = rt.vis.gpuBins!
  assert.notEqual(grown, before, 'made again for the wider page')
  assert.equal(grown.cap, before.cap, 'at the room the list had: for the batches alone')
  assert.equal(grown.maxCorners, 3 * WIDE, 'made for the widest page')
  assert.ok(grown.perRow * grown.corners >= 3 * WIDE, 'its batches launch every corner of it')
  destroyRetired(device)
  assert.equal(freed, 1, 'the old ones let go once')
  followVisibleTables(rt, device)
  assert.equal(rt.vis.gpuBins, grown, 'kept while the widest page stands')
})
