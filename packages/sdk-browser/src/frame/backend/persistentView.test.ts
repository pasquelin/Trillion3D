// The persistent-view base. A view drawn beside the main one every frame keeps its own hold,
// Hi-Z pyramid, target grant, anti-aliasing history and effect chain: the main view's hold is never
// reset by it, and once both are sized neither asks the device anything.
import { HOLD_WITHIN } from '../loop/hold.fixture.ts'
import { WHY_CAUSES } from '../../diagnostic/why/names.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import { camera, flushedGpuScene, quadScene } from './testScenes.fixture.ts'
import { awayCamera, drawnQuad } from './drawnQuad.fixture.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { renderWebgpuPages } from '../render/render.ts'
import {
  addWebgpuView,
  placeMainView,
  removeWebgpuView,
  renderWebgpuView,
  resizeWebgpuView,
} from './state/persistentView.ts'
import type { Engine } from '../../session/engine/types.ts'
import { families } from '../../session/host/families.ts'
import { raiseOutOfMemory } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { createGuideSet } from '../../modules/guides/engine.ts'
import { guidesMoved, guidesShown } from '../render/encodeGuides.ts'
import { useWebgpuView } from './state/viewSwitch.ts'
import { standInPresenter } from '../../gpu/core/presenter.fixture.ts'

// The effects' code, which a frame that draws them waits for (`familyUse.ts`), arrived.
await families.effects.load()

const RECT = { x: 4, y: 4, width: 16, height: 8 }

/** The width a texture descriptor names, whichever form the engine gave its size. */
const widthOf = (size: GPUExtent3DStrict) =>
  Array.isArray(size) ? size[0] : (size as GPUExtent3DDict).width

test('targets a view made at once that the device refused are refused on that view, whichever is drawn', async (t) => {
  const { rt, gpu } = await drawnQuad()
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  // The device refuses the side view's display colour, made at its size, in the scope it is made in.
  const make = gpu.device.createTexture.bind(gpu.device)
  gpu.device.createTexture = (descriptor: GPUTextureDescriptor) => {
    const made = make(descriptor)
    if (descriptor.label === 'Trillion3D display color' && widthOf(descriptor.size) === RECT.width)
      raiseOutOfMemory(gpu.scopes, 'Out of memory')
    return made
  }
  const main = t.mock.method(rt.views.main.scale, 'memoryRefused')
  const own = t.mock.method(side.scale, 'memoryRefused')
  renderWebgpuView(rt, side, awayCamera(), 0)
  assert.equal(side.gpu.targetGrant?.mode, 'made', 'made in the frame that asked them')
  await side.gpu.targetGrant?.done
  assert.equal(rt.views.active, rt.views.main, 'the main view is drawn when the verdict comes')
  assert.deepEqual(
    [own.mock.callCount(), main.mock.callCount()],
    [1, 0],
    'refused on the view that asked, never the main one',
  )
  await removeWebgpuView(rt, side)
})

test('drawing another view every frame never resets the main view’s hold, nor asks the device', async () => {
  installGpuGlobals()
  // The blend-only quad, whose still view holds.
  const scene = quadScene()
  scene.metadata.primitives[0].pass = 'clustered-blend'
  scene.material.transparent = true
  scene.material.opacity = 0.5
  // A view whose temporal pass runs draws every frame (`taaRuns`): the hold is the plain view's.
  const { backend, textures } = await flushedGpuScene(scene, { temporalAntialiasing: false })
  const side = await (backend as Engine).addView({ rect: RECT })
  /** One host frame: the main view, then the side one; whether the main view was held. The
   *  frame's verdict stays the main view's image's, whatever the side one's was. */
  const frame = async () => {
    backend.render(camera())
    const { frameHeld: held, frameVerdict, drawnBecause } = backend.metrics()
    side.render(awayCamera(), 0)
    const after = backend.metrics()
    assert.deepEqual([after.frameVerdict, after.drawnBecause], [frameVerdict, drawnBecause])
    await backend.flush()
    return held
  }
  let frames = 0
  while (!(await frame())) assert.ok(frames++ < HOLD_WITHIN, 'the main view holds')
  // The side view's own pass is rigged in the background meanwhile: its targets come once, the
  // image after the visibility raster its targets span is compiled (`ensureGpuRaster`).
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate)
  await frame()
  await frame()
  // The establishment ends on its final image, drawn before the hold.
  frames = 0
  while (!(await frame())) assert.ok(frames++ < HOLD_WITHIN, 'the main view holds again')
  const made = textures.length
  for (let i = 0; i < 3; i++) assert.equal(await frame(), true, 'and stays held')
  assert.equal(textures.length, made, 'no view is sized again: no pyramid, no target is made')
  await side.release()
  await backend.dispose()
})

test('a target grant lands on the view that asked for it, whichever is drawn', async () => {
  const { rt } = await drawnQuad()
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  const mainVerdict = rt.run.frameVerdict
  const metrics = renderWebgpuView(rt, side, awayCamera(), 0)
  assert.equal(rt.views.active, rt.views.main, 'the main view is drawn again at once')
  assert.deepEqual(
    [metrics.frameVerdict, metrics.drawnBecause, rt.run.frameVerdict],
    ['heldOnAnswer', null, mainVerdict],
    'the side view held on the targets it asked, its own verdict; the main view keeps its own',
  )
  const asked = side.gpu.targetGrant
  assert.ok(asked && rt.gpu.targetGrant === undefined, 'the side view asked, not the main one')
  await asked.done
  assert.equal(side.gpu.targetGrant, undefined, 'answered on the side view')
  assert.deepEqual(side.gpu.targetSize, [16, 8])
  assert.deepEqual(rt.gpu.targetSize, [32, 32], 'the main view keeps its targets')
  await removeWebgpuView(rt, side)
})

test('a persistent view accumulates its own history, the main view’s left as it was', async () => {
  const { rt } = await drawnQuad()
  const main = rt.gpu.temporal!
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  // Its first image asks its targets, its second is held on the visibility raster they span
  // (`ensureGpuRaster`): the third accumulates. The flush after a held image waits for that compile
  // and draws the main view's pose again, a main image of its own: only the side view's images are
  // told apart from it.
  for (let i = 0; i < 3; i++) {
    const frame = { ...main.frame }
    renderWebgpuView(rt, side, camera(), 0)
    assert.deepEqual({ ...main.frame }, frame, 'the main view’s history is untouched')
    await flushWebgpuPages(rt)
  }
  const own = side.gpu.temporal
  assert.ok(own && own !== main, 'a pass of its own')
  assert.equal(own.frame.active, true, 'no capture: it accumulates')
  assert.equal(rt.gpu.temporal, main)
  await removeWebgpuView(rt, side)
})

test('a persistent view is no capture: it draws the effect chain, with its own targets', async () => {
  const effects = new EffectChain().add(effect.bloom())
  const { rt } = await drawnQuad({ effects })
  // The chain is the lit image's: a view that shows the albedo draws none.
  rt.lights.store.setView('lit')
  for (let i = 0; i < 4; i++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt)
  }
  const chain = rt.gpu.effects
  assert.ok(chain, 'the main view draws the chain')
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  // Its first image asks its targets, its second is held on the visibility raster they span
  // (`ensureGpuRaster`), the third draws and the fourth has made its chain.
  for (let i = 0; i < 4; i++) {
    renderWebgpuView(rt, side, camera(), 0)
    await flushWebgpuPages(rt)
  }
  assert.equal(rt.capture.capturing, false)
  assert.ok(side.gpu.effects && side.gpu.effects !== chain, 'its chain, at its own size')
  renderWebgpuPages(rt, camera())
  assert.equal(rt.gpu.effects, chain, 'the main view keeps its own')
  await removeWebgpuView(rt, side)
})

test('a persistent view draws at its own render scale and says what its image cost', async () => {
  const { rt } = await drawnQuad()
  const added = await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 32, height: 16 } })
  const side = added.view
  added.setRenderScale(0.5)
  added.setTemporalAntialiasing('off')
  renderWebgpuView(rt, side, camera(), 3)
  await side.gpu.targetGrant?.done
  const metrics = renderWebgpuView(rt, side, camera(), 3)
  assert.equal(metrics.index, 3)
  assert.deepEqual([metrics.renderWidth, metrics.renderHeight], [16, 8], 'half its viewport')
  assert.equal(metrics, side.metrics, 'the record it keeps, no frame allocating one')
  assert.deepEqual(rt.gpu.targetSize, [32, 32], 'the main view keeps its scale')
  await removeWebgpuView(rt, side)
  assert.throws(() => renderWebgpuView(rt, side, camera(), 3), /VIEW_RELEASED/)
})

test('the main view placed at a rectangle presents there from its next image, a move breaking its hold once', async (t) => {
  const { rt } = await drawnQuad()
  const breaks = t.mock.method(rt.run.gate, 'breakView')
  placeMainView(rt, { x: 1.4, y: 2.6, width: 10.2, height: 4 })
  assert.deepEqual(rt.views.main.rect, { x: 1, y: 3, width: 10, height: 4 }, 'whole canvas pixels')
  assert.equal(breaks.mock.callCount(), 1, 'its held image broken')
  assert.equal(
    WHY_CAUSES[breaks.mock.calls[0].arguments[0] as number],
    'viewPlaced',
    'for its place: a new size moves the camera through its viewport',
  )
  placeMainView(rt, { x: 1, y: 3, width: 10, height: 4 })
  assert.equal(breaks.mock.callCount(), 1, 'the same rectangle breaks nothing')
  placeMainView(rt, undefined)
  assert.equal(rt.views.main.rect, undefined, 'the whole canvas again')
  assert.equal(breaks.mock.callCount(), 2)
})

test('the main view placed elsewhere at its size names its place alone; at a new size, the camera’s viewport moved', async (t) => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const reader = openWhy(why)
  const moves = t.mock.method(rt.run.gate.hold, 'cameraMoved')
  /** The main view's next image: its causes, and the camera moves its hold counted for it. */
  const next = async () => {
    reader.read()
    moves.mock.resetCalls()
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt)
    const images = reader.read()!.images.filter(({ role }) => role === 'main')
    return [images.flatMap(({ causes }) => causes), moves.mock.callCount()] as const
  }
  placeMainView(rt, { x: 0, y: 0, width: 32, height: 32 })
  await next()
  // Elsewhere on the canvas, at the same size: the place moved, the camera did not.
  placeMainView(rt, { x: 4, y: 0, width: 32, height: 32 })
  assert.deepEqual(await next(), [['viewPlaced'], 0], 'its place alone, no camera move')
  // At a new size, which the host writes as the view's viewport: the camera's viewport moved.
  placeMainView(rt, { x: 4, y: 0, width: 16, height: 32 })
  rt.setup.viewport = [16, 32]
  const [resized, moved] = await next()
  assert.ok(resized.includes('viewMoved'), 'its viewport moved')
  assert.equal(moved, 1, 'one camera move: `view` names it before the work its move owes itself')
})

test('a view whose camera keeps its own shape is drawn at its picture, inside its frame or its own canvas', async () => {
  const { rt } = await drawnQuad()
  const { view } = await addWebgpuView(rt, { rect: RECT })
  assert.equal(view.ownsCanvas, false, 'placed on the main canvas')
  resizeWebgpuView(view, 0, 0, { x: 8.4, y: 4, width: 8, height: 8 }, RECT)
  assert.deepEqual(view.rect, { x: 8, y: 4, width: 8, height: 8 })
  assert.deepEqual(view.frame, RECT, 'its bars fill the rest of its rectangle')
  assert.deepEqual(view.viewport, [8, 8], 'drawn at its picture alone')
  resizeWebgpuView(view, 0, 0, RECT)
  assert.equal(view.frame, undefined, 'its camera keeps no shape: no bars')
  // A view on a canvas of its own takes a rectangle of it, and gives it back.
  view.ownsCanvas = true
  resizeWebgpuView(view, 30, 10, { x: 5, y: 0, width: 20, height: 10 })
  assert.deepEqual([view.rect, view.viewport], [{ x: 5, y: 0, width: 20, height: 10 }, [20, 10]])
  resizeWebgpuView(view, 30, 10)
  assert.deepEqual([view.rect, view.viewport], [undefined, [30, 10]], 'the whole canvas again')
  await removeWebgpuView(rt, view)
})

test('a view presents its bars on the main canvas, and clears a canvas of its own around its picture', async () => {
  const { rt } = await drawnQuad()
  const { view } = await addWebgpuView(rt, { rect: RECT })
  const presented: unknown[][] = []
  view.gpu.presenter = standInPresenter({
    present: (...args: unknown[]) => (presented.push(args.slice(4)), true),
  })
  const picture = { x: 8, y: 4, width: 8, height: 8 }
  resizeWebgpuView(view, 0, 0, picture, RECT)
  for (let i = 0; i < 3 && !presented.length; i++) {
    renderWebgpuView(rt, view, camera(), 0)
    await flushWebgpuPages(rt)
  }
  assert.deepEqual(presented.at(-1), [picture, false, RECT], 'its frame filled, the canvas kept')
  resizeWebgpuView(view, 0, 0, RECT)
  view.ownsCanvas = true
  resizeWebgpuView(view, 30, 10, picture)
  presented.length = 0
  for (let i = 0; i < 3 && !presented.length; i++) {
    renderWebgpuView(rt, view, camera(), 0)
    await flushWebgpuPages(rt)
  }
  assert.deepEqual(presented.at(-1), [picture, true, undefined], 'its own canvas cleared around it')
  view.gpu.presenter = undefined
  await removeWebgpuView(rt, view)
})

// A view placed on the main canvas puts the main view's image back from its display in a task the
// main view takes no texture (`mainCanvasImage`): an image the main view composed onto the canvas
// alone before is written into its display as the view is added, never composed again inside that
// view's frame, from that view's words.
test('a view placed on the main canvas has the main view’s image composed onto the canvas alone written into its display as it is added', async (t) => {
  const { rt } = await drawnQuad()
  const { gpu } = rt
  gpu.composedDisplay = gpu.displayTexture
  // Its last image composed onto the canvas alone, from the lit image itself: what it kept is the
  // record the display's state names (`composingOnCanvas`), composed again from it alone.
  gpu.canvasOnly = gpu.images.canvas[0]
  const recompose = t.mock.method(gpu.deferred!, 'recompose', () => {})
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  assert.equal(recompose.mock.callCount(), 1, 'composed into the display as the view is added')
  assert.equal(gpu.canvasOnly, undefined, 'the display holds the main view’s image')
  await removeWebgpuView(rt, side)
})

test('each view keeps the change of the guides it last drew: one drawing them holds no other on it', async () => {
  const { rt } = await drawnQuad()
  const { view: side } = await addWebgpuView(rt, { rect: RECT })
  const guides = createGuideSet()
  rt.context.guides = guides
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guidesShown(rt)
  assert.equal(guidesMoved(rt), false, 'the main view drew them')
  useWebgpuView(rt, side)
  assert.equal(guidesMoved(rt), true, 'the side view never did: drawn again')
  guidesShown(rt)
  useWebgpuView(rt, rt.views.main)
  assert.equal(guidesMoved(rt), false, 'the main view’s own change kept')
  await removeWebgpuView(rt, side)
})
