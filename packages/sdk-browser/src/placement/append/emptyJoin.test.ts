// A session opened on a scene of no shape and no model holds no GPU cut, and takes content all the
// same: a source that joins it is never refused as a closing session's — the cut made over it is
// the session's first, adopted at the image after, and draws it. A session that closes while a
// source joins has the join answer so, one value, never a throw (`closed`, `SESSION_CLOSED`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { triangleGeometry } from '../../session/engine/pagesEngineScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { drawSourceOf } from '../../geometry/selection/drawSource.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'
import { emptySession } from './classMove.fixture.ts'
import { SESSION_CLOSED } from '../engineSceneUpdates.ts'
import { backendSetters } from '../../frame/backend/backendApi.ts'

/** A source of one green triangle drawn by one row, at rank 7. */
function triangleSource() {
  const rows = createPlacementRows(1)
  rows.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  rows.live[0] = 1
  const mesh = G.mesh(triangleGeometry(), G.basicSurface({ color: 0x00ff00, side: G.DOUBLE_SIDE }))
  return drawSourceOf(mesh, { meshes: 7, primitives: 0, placements: rows })
}

test('a source joins a session opened on nothing: the cut made over it is its first, and draws it', async () => {
  const { rt } = await emptySession()
  assert.equal(rt.run.gpuSelection, undefined, 'opened with no cut')
  const source = triangleSource()
  assert.equal(await addWebgpuPlacements(rt, source, primitive(7, 'held')), undefined, 'taken')
  for (let image = 0; image < 3; image++) {
    renderWebgpuPages(rt, camera())
    await rt.growth?.making
    await flushWebgpuPages(rt)
  }
  assert.ok(rt.run.gpuSelection, 'the session’s first cut')
  assert.equal(rt.layout.selectionRoots.length, 1, 'over the root that joined')
  assert.ok(rt.run.submittedTriangles > 0, 'which it draws')
})

test('a source whose session closes while it joins is answered that the session closed, never thrown, the session saying it stopped', async () => {
  const { rt } = await emptySession()
  const engine = backendSetters(rt)
  const joining = addWebgpuPlacements(rt, triangleSource(), primitive(7, 'held'))
  assert.equal(engine.stopped(), false, 'live')
  rt.closer.abort()
  assert.equal(await joining, SESSION_CLOSED)
  assert.equal(engine.stopped(), true, 'stopped')
})
