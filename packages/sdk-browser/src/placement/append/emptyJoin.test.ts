// A session opened on a scene of no shape and no model holds no GPU cut, and takes content all the
// same: a source that joins it is never refused as a closing session's — the cut made over it is
// the session's first, adopted at the image after, and draws it. A session that closes while a
// source joins has the join answer so, one value, never a throw (`closed`, `SESSION_CLOSED`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'
import { emptySession, rowSource, surfaceOf } from './classMove.fixture.ts'
import { SESSION_CLOSED } from '../engineSceneUpdates.ts'
import { backendSetters } from '../../frame/backend/backendApi.ts'

/** A source of one green triangle drawn by one row, at rank 7 (`rowSource`). */
const triangleSource = () => rowSource(surfaceOf())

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
