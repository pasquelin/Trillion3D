// Each view keeps the world's time its last image was drawn at (`WebgpuRun.drawnTime`): what a term
// that moves by the world's time asks its own view (`worldTimeMoved`). A view drawn beside the main
// one in the same frame never makes the main one's time look stood, nor the other way round. The
// image's own time is stamped once it is submitted: every pass of it — a decal's, a light
// pattern's, the surface atlas's — reads the time of the view's last image, never the one it just
// took; a frame that drew none stamps nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad, awayCamera } from './drawnQuad.fixture.ts'
import { camera } from './testScenes.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { createWebgpuView } from './state/view.ts'
import { releaseWebgpuView, useWebgpuView } from './state/viewSwitch.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { worldTimeMoved } from '../../materials/graph/clocks.ts'

test('each view keeps the world’s time its last image was drawn at', async () => {
  const now = Float64Array.of(4)
  const { rt } = await drawnQuad({ worldClock: now })
  renderWebgpuPages(rt, camera())
  await flushWebgpuPages(rt)
  assert.equal(rt.run.drawnTime, 4, 'the main view’s image drawn at the world’s time')
  assert.equal(worldTimeMoved(rt), false, 'its time stood since')
  const side = createWebgpuView(16, 16, { role: VIEW_ROLE.aside })
  useWebgpuView(rt, side)
  assert.ok(Number.isNaN(rt.run.drawnTime), 'a view aside drew none yet')
  assert.equal(worldTimeMoved(rt), true)
  now[0] = 5
  renderWebgpuPages(rt, awayCamera())
  await flushWebgpuPages(rt)
  assert.equal(rt.run.drawnTime, 5)
  useWebgpuView(rt, rt.views.main)
  assert.equal(rt.run.drawnTime, 4, 'the main view’s own, whatever the view beside drew')
  assert.equal(worldTimeMoved(rt), true, 'the time moved since the main view’s image')
  releaseWebgpuView(rt, side)
})

test('a pass of an image reads the time of the view’s last image, its own stamped once it is drawn', async () => {
  const now = Float64Array.of(4)
  const { rt } = await drawnQuad({ worldClock: now })
  // The cut's entry (`renderGpuCut`) marks its start: what a pass of the image reads there.
  const seen: boolean[] = []
  let start = 0
  Object.defineProperty(rt.timing.marks, 'cpuStart', {
    configurable: true,
    get: () => start,
    set: (at: number) => void ((start = at), seen.push(worldTimeMoved(rt))),
  })
  // Each image from another place, so that none is held.
  const draw = async (at: Parameters<typeof renderWebgpuPages>[1]) => {
    renderWebgpuPages(rt, at)
    await flushWebgpuPages(rt)
  }
  now[0] = 4.016
  await draw(awayCamera())
  await draw(camera())
  now[0] = 4.032
  await draw(awayCamera())
  assert.deepEqual(seen, [true, false, true], 'moved, paused, moved again since the last image')
  assert.equal(rt.run.drawnTime, 4.032, 'the last image’s time, stamped once drawn')
})

test('a frame that draws no image stamps no time: the view keeps its last image’s', async () => {
  const now = Float64Array.of(4)
  const { rt } = await drawnQuad({ worldClock: now })
  assert.ok(rt.run.gpuSelection, 'the quad is cut')
  now[0] = 4.032
  renderWebgpuPages(rt, awayCamera())
  await flushWebgpuPages(rt)
  assert.equal(rt.run.drawnTime, 4.032)
  // The root cover not resident: the cut waits, and the frame draws no image (`renderGpuCut`).
  Object.defineProperty(rt.services.bootstrapState, 'ready', { get: () => false })
  now[0] = 5
  renderWebgpuPages(rt, camera())
  assert.deepEqual([rt.run.frameHeld, rt.run.heldEmpty], [false, false], 'the frame was not held')
  assert.equal(rt.run.drawnTime, 4.032, 'the time of the view’s last image')
})

test('an image said not drawn while a frame drawn before holds its submit is neither stamped nor kept', async () => {
  const now = Float64Array.of(4)
  const { rt } = await drawnQuad({ worldClock: now })
  now[0] = 4.032
  renderWebgpuPages(rt, awayCamera())
  await flushWebgpuPages(rt)
  const kept = rt.run.gate.revisions.view
  // A frame drawn before its slot holds its last part (`sendImage`); this one finds no target.
  Object.assign(rt.run, { owed: { due: NaN, part: {} } })
  Object.assign(rt.vis, { visView: undefined })
  now[0] = 5
  renderWebgpuPages(rt, camera())
  Object.assign(rt.run, { owed: undefined })
  assert.equal(rt.run.frameVerdict, 'notDrawn', 'said not drawn')
  assert.equal(rt.run.drawnTime, 4.032, 'the time of the view’s last image')
  assert.equal(
    rt.run.gate.hold.same(rt.run.gate.revisions),
    false,
    'not kept: its view never drawn',
  )
  assert.notEqual(rt.run.gate.revisions.view, kept)
})
