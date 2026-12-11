// A paused world's view settles though a decal on it reads the world's time, and once the world is
// resumed it is drawn again, and at each image while the time runs: the hold asks the clocks the
// decal reads against the view's last image itself (`decalsWaiting`), never an answer the last
// paused image saved, nor one a view drawn beside it gave. On the red quad, prepared on the tests'
// device at a fixed render scale.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { createWebgpuView } from '../../frame/backend/state/view.ts'
import { releaseWebgpuView, useWebgpuView } from '../../frame/backend/state/viewSwitch.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { everyImageTerms } from '../../frame/loop/everyImage.ts'
import { disposeWebgpuPages } from '../../frame/io/metrics.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { aMillisecond, stepUntil } from '../../../../../tests/kit/turns.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** One frame of `rt`'s main view, drawn or held and flushed, the compiles it asked given time to
 *  land: its verdict (`FrameMetrics.frameVerdict`). */
async function frame(rt: WebgpuPagesRuntime) {
  renderWebgpuPages(rt, camera())
  await flushWebgpuPages(rt)
  await aMillisecond()
  return rt.run.frameVerdict
}

/** A store of one decal at the quad, whose graph reads the world's time. */
function pulsing() {
  const pulse = material.graph('deferredDecal')
  pulse.output('baseColor', pulse.multiply(pulse.constant(1, 0, 0), pulse.time()))
  const decals = createSceneDecalStore()
  decals.add({
    id: 'pulse',
    matrix: Array.from(IDENTITY_MATRIX4),
    graph: pulse,
  })
  return decals
}

/** Whether an image drawn on `gpu` laid the decal on the quad. */
const laid = (gpu: Awaited<ReturnType<typeof drawnQuad>>['gpu']) =>
  gpu.draws.some((draw) => draw.fragment === 'decalLay')

test('a paused world’s view settles under a decal on its time, and once resumed is drawn at each image while the time runs', async (t) => {
  // The world paused at 2 s from the start: its time stands.
  const now = Float64Array.of(2)
  const { rt, gpu } = await drawnQuad({
    worldClock: now,
    sceneDecals: pulsing(),
    renderScale: 1,
  })
  t.after(() => disposeWebgpuPages(rt))
  let verdict = ''
  for (let k = 0; k < 400 && verdict !== 'still'; k++) verdict = await frame(rt)
  assert.equal(verdict, 'still', 'the paused view settled: no image drawn')
  assert.ok(laid(gpu), 'the decal was laid on the quad')
  assert.ok(!everyImageTerms(rt).includes('decals'), 'its decal asks nothing while the time stands')
  now[0] += 0.016
  assert.ok(everyImageTerms(rt).includes('decals'), 'resumed: its decal asks the view again')
  for (let k = 0; k < 3; k++) {
    assert.equal(await frame(rt), 'drawn', `image ${k} drawn while the time runs`)
    now[0] += 0.016
  }
})

test('a view drawn beside the main one, its decal out of sight, never makes the main one’s decal stand', async (t) => {
  const now = Float64Array.of(2)
  const { rt, gpu } = await drawnQuad({
    worldClock: now,
    sceneDecals: pulsing(),
    renderScale: 1,
  })
  t.after(() => disposeWebgpuPages(rt))
  await stepUntil(() => laid(gpu), 100, frame, rt)
  assert.ok(laid(gpu), 'the main view laid the decal')
  const side = createWebgpuView(16, 16, { role: VIEW_ROLE.aside })
  useWebgpuView(rt, side)
  renderWebgpuPages(rt, awayCamera())
  await flushWebgpuPages(rt)
  useWebgpuView(rt, rt.views.main)
  releaseWebgpuView(rt, side)
  now[0] += 0.016
  assert.ok(everyImageTerms(rt).includes('decals'), 'the main view’s decal asks it again')
})
