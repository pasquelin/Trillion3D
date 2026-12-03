// A window's edge dragged asks a new size at every frame: the targets, their histories and the
// canvas's buffer stay while it moves, the image drawn at the box's shape (`displayMoving.ts`); the
// exact size is made at once at the first move, once it rests, and past the drift.
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
  resizeWebgpuView,
} from '../backend/state/persistentView.ts'
import { grantFrameTargets } from './targetGrant.ts'
import { armed } from '../loop/framePipelines.fixture.ts'
import { drawFinalImage } from '../loop/hold.fixture.ts'
import { holdWebgpuFrame } from '../loop/hold.ts'
import { keepsTargets } from './displayMoving.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { moving, movingBackend } from './displayMoving.fixture.ts'

test('a resize in one go is made at once, at its exact size', async (t) => {
  const { frame, shown } = await moving(t)
  await frame(48, 40)
  assert.deepEqual(shown(), [48, 40])
})

test('while the size moves nothing is made, the histories stay, and each frame is drawn', async (t) => {
  const { rt, frame, shown, made } = await moving(t)
  await frame(40, 32)
  const temporal = rt.gpu.temporal,
    textures = made()
  for (const width of [41, 43, 46, 44, 47]) {
    await frame(width, 32)
    assert.deepEqual(shown(), [40, 32], 'the targets in place')
    assert.equal(rt.run.frameVerdict, 'drawn', 'the image follows the camera')
  }
  assert.equal(made(), textures, 'nothing made')
  assert.equal(rt.gpu.temporal, temporal, 'the history stays')
})

test('once the size rests the exact size is made at once, never before', async (t) => {
  const { rt, frame, shown } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  await frame(44, 32, 100)
  assert.deepEqual(shown(), [40, 32], 'not yet at rest')
  assert.equal(rt.run.frameHeld, false, 'never said still: its exact size is owed')
  await frame(44, 32, 60)
  assert.deepEqual(shown(), [44, 32], 'at rest')
})

test('a size that drifts past the bound is made at once, on either axis', async (t) => {
  const { frame, shown } = await moving(t)
  await frame(40, 32)
  await frame(59, 32)
  assert.deepEqual(shown(), [40, 32], 'within the bound')
  await frame(61, 32)
  assert.deepEqual(shown(), [61, 32], 'wider past it')
  await frame(61, 30)
  assert.deepEqual(shown(), [61, 32], 'within the bound')
  await frame(61, 20)
  assert.deepEqual(shown(), [61, 20], 'lower past it')
})

test('prepare and a view placed on the canvas ask the exact size while it moves', async (t) => {
  const { rt, frame, shown } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  assert.deepEqual(shown(), [40, 32])
  await grantFrameTargets(rt, rt.gpu.device!)
  assert.deepEqual(shown(), [44, 32], 'held: the exact size')
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  await frame(46, 32)
  assert.deepEqual(shown(), [46, 32], 'a view on the canvas, in its pixels: the exact size')
  await removeWebgpuView(rt, view)
})

test('images further apart than the rest are still a drag: the heaviest scenes keep their targets', async (t) => {
  const { frame, shown, made } = await moving(t)
  await frame(40, 32)
  const textures = made()
  await frame(42, 32, 200)
  await frame(44, 32, 200)
  assert.deepEqual(shown(), [40, 32], 'each image moved the size')
  assert.equal(made(), textures, 'nothing made')
  await frame(44, 32, 200)
  assert.deepEqual(shown(), [44, 32], 'an image that did not, past the rest: at rest')
})

test('the scale keeps its bounds and its history while the size moves', async (t) => {
  const { rt, frame, shown } = await moving(t)
  await frame(40, 32)
  const fitted = t.mock.method(rt.views.main.scale, 'fit')
  await frame(44, 32)
  await frame(46, 32)
  assert.deepEqual(shown(), [40, 32])
  assert.equal(fitted.mock.callCount(), 0, 'no size fitted: fitting one restarts its history')
  await frame(46, 32, 200)
  assert.ok(fitted.mock.callCount() > 0, 'fitted at rest')
})

test('views of their own keep the main view’s targets; those drawn at its shape do not, but parked', async (t) => {
  const { rt, frame, shown } = await moving(t)
  await frame(40, 32)
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  view.rect = undefined
  await frame(42, 32)
  assert.deepEqual(shown(), [40, 32], 'a view on a canvas of its own follows none but its own')
  Object.assign(view, { role: VIEW_ROLE.skyFace })
  await frame(44, 32)
  assert.deepEqual(shown(), [40, 32], 'a face of the sky follows no canvas')
  Object.assign(view, { role: VIEW_ROLE.markedDepth })
  view.parked = true
  await frame(46, 32)
  assert.deepEqual(shown(), [40, 32], 'a marked depth parked draws nothing')
  view.parked = false
  await frame(48, 32)
  assert.deepEqual(shown(), [48, 32], 'the marked depth draws at the main image’s shape')
  Object.assign(view, { role: VIEW_ROLE.planarReflection })
  await frame(50, 32)
  assert.deepEqual(shown(), [50, 32], 'a mirror too')
  await removeWebgpuView(rt, view)
})

test('the engine’s own views are drawn at the size it gives them, whatever it does', async (t) => {
  const { rt, tick } = await moving(t)
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  view.rect = undefined
  Object.assign(view, { role: VIEW_ROLE.markedDepth })
  view.parked = true
  for (const width of [16, 18, 20, 22]) {
    tick()
    resizeWebgpuView(view, width, 8)
    renderWebgpuView(rt, view, awayCamera(), 0)
    assert.equal(view.gpu.displaySize[0], width)
  }
  await removeWebgpuView(rt, view)
})

test('a session whose page leads its frames never keeps them: no next frame is sure to come', async () => {
  const { rt } = await drawnQuad()
  for (const width of [40, 44, 46]) {
    rt.setup.viewport[0] = width
    renderWebgpuPages(rt, camera())
    assert.equal(rt.gpu.displaySize[0], width)
  }
})

test('a view placed on the canvas is drawn at its exact size while it moves', async (t) => {
  const { rt } = await moving(t)
  const rect = { x: 4, y: 4, width: 16, height: 8 }
  const { view } = await addWebgpuView(rt, { rect })
  for (const width of [18, 20, 22]) {
    resizeWebgpuView(view, 0, 0, { ...rect, width })
    renderWebgpuView(rt, view, awayCamera(), 0)
    assert.equal(view.gpu.displaySize[0], width, 'in the canvas’s pixels: never scaled')
  }
  await removeWebgpuView(rt, view)
})

test('a view on a canvas of its own keeps its targets while it moves, as the main view does', async (t) => {
  const { rt, tick } = await moving(t)
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  // No rectangle: the frame rule of a view drawn on its own canvas.
  view.rect = undefined
  const draw = (width: number) => {
    tick()
    resizeWebgpuView(view, width, 8)
    renderWebgpuView(rt, view, awayCamera(), 0)
    return view.gpu.displaySize[0]
  }
  assert.equal(draw(16), 16, 'drawn at its size')
  assert.equal(draw(18), 18, 'its first move: the exact size')
  assert.equal(draw(20), 18, 'kept while it moves')
  assert.deepEqual(rt.gpu.displaySize, [32, 32], 'the main view’s own stay')
  await removeWebgpuView(rt, view)
})

test('a size follows while a capture draws, so its next frame is no move', async (t) => {
  const { rt, frame } = await moving(t)
  await frame(40, 32)
  rt.capture.capturing = true
  rt.setup.viewport[0] = 44
  assert.equal(keepsTargets(rt), false, 'a capture makes the exact size')
  assert.deepEqual(rt.views.main.displayMove?.size, [44, 32])
  rt.capture.capturing = false
})

test('a grant held beside targets in place is asked on: no keep leaves its frames waiting', async (t) => {
  const { rt, frame } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  rt.setup.viewport[0] = 46
  assert.equal(keepsTargets(rt), true, 'free of it, kept')
  // A pyramid refused, say (`grantHiz`): settled, waiting to ask again, its targets in place.
  rt.gpu.targetGrant = { mode: 'held', settled: true } as unknown as NonNullable<
    typeof rt.gpu.targetGrant
  >
  rt.setup.viewport[0] = 48
  assert.equal(keepsTargets(rt), false)
  rt.gpu.targetGrant = undefined
})

test('a marked depth no object asks any more leaves the targets kept: it draws nothing', async (t) => {
  const { rt, backend, frame, shown } = await movingBackend(t)
  try {
    const asking = t.mock.method(rt.vis.rootOffsets, 'askingMarkedDepth', () => new Set([0]))
    await frame(40, 32)
    await frame(44, 32)
    assert.deepEqual(shown(), [44, 32], 'while it draws, at the canvas’s shape: the exact size')
    asking.mock.mockImplementation(() => new Set())
    await frame(46, 32)
    assert.deepEqual(shown(), [44, 32], 'parked before the main image: kept from that frame on')
  } finally {
    backend.dispose()
  }
})

test('a still frame is never said still while the exact size is owed', () => {
  const { rt, device } = armed()
  drawFinalImage(rt, device)
  rt.gpu.hdrTexture ??= {} as GPUTexture
  rt.gpu.displaySize = [32, 32]
  rt.setup.viewport = [32, 32]
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(rt.run.frameHeld, true, 'the targets at the size: the still frame')
  rt.setup.viewport[0] = 36
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(rt.run.frameHeld, false, 'kept at another size: a frame is still owed')
  rt.gpu.displaySize[0] = 1
  rt.setup.viewport[0] = 0
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(rt.run.frameHeld, true, 'a viewport of nothing is drawn at one pixel: nothing owed')
})
