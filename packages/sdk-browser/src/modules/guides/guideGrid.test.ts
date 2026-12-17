// The ground grid of the guides (`Guides.grid`): a guide of no vertex, declared as the others are,
// drawn by one surface the screen bounds, whatever the ground it covers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { frameFamilies } from '../../session/frameFamilies.ts'
import { askGuidePass } from '../../frame/render/encodeGuides.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createGuideSet, GUIDE_VERTEX_CEILING } from './guideSet.ts'
import { GUIDE_UNIFORM_FLOATS } from './guideShaders.ts'
import { GRID_UNIFORM_FLOATS } from './guideGridView.ts'
import { createWebgpuGuidePass } from './guidePass.ts'
import { GUIDE_GRID_LOOK } from './guideGrid.ts'
import { DOWN_VIEW, encodeImage } from './guidePass.fixture.ts'

/** The images of these tests, seen straight down onto the grid. */
const DOWN = { camera: DOWN_VIEW }
import { worldOf } from './guidesModule.fixture.ts'

await families.guides.load()

/** The kit's device and an encoder of its own. */
function recorder() {
  const gpu = fakeDevice()
  return { ...gpu, encoder: gpu.device.createCommandEncoder() }
}

test('grid declares a guide handle that setVisible, setTransform and remove work on', () => {
  let frames = 0
  const guides = createGuideSet(() => frames++)
  const grid = guides.grid({ step: 0.5, fadeWays: 1.5 })
  assert.equal(frames, 1, 'declared, it asks its frame')
  assert.deepEqual([grid.step, grid.fadeWays, grid.levels], [0.5, 1.5, GUIDE_GRID_LOOK.levels])
  assert.equal(grid.color, GUIDE_GRID_LOOK.color, 'each member its default where unset')
  assert.equal(grid.setVisible(false), grid)
  assert.equal(guides.visibleInstances(), 0, 'hidden, nothing drawn')
  grid.step = 2
  assert.equal(frames, 2, 'a hidden grid restyled asks no frame')
  grid.setVisible(true)
  assert.equal(guides.visibleInstances(), 1, 'one surface')
  const before = guides.revisionFor()
  grid.majorColor = '#ff0000'
  assert.equal(grid.majorColor, 0xff0000)
  assert.ok(guides.revisionFor() > before, 'a write draws the next image')
  grid.majorColor = 0xff0000
  assert.equal(frames, 4, 'the same value asks nothing')
  const lifted = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1]
  assert.equal(grid.setTransform(lifted), grid)
  assert.equal(frames, 5, 'placed, its frame asked')
  for (const [field, value] of [
    ['step', 0],
    ['levels', 2.5],
    ['levels', 9],
    ['fadeWays', 0.5],
    ['width', -1],
    ['hazeGone', Number.NaN],
    ['fadeWhole', 0],
    ['fadeGone', 0],
  ] as const)
    assert.throws(
      () => Object.assign(grid, { [field]: value }),
      TypeError,
      `${field} ${value} refused`,
    )
  assert.throws(() => guides.grid({ fadeWhole: -2 }), TypeError, 'refused at the making too')
  for (const value of [undefined, null, 'not a colour'])
    assert.throws(
      () => Object.assign(grid, { axisXColor: value }),
      (error: unknown) => error instanceof TypeError && error.message.includes('axisXColor'),
      `axisXColor ${String(value)} refused, the field named`,
    )
  assert.throws(
    () => guides.grid({ color: null as never }),
    TypeError,
    'a colour of null refused at the making',
  )
  assert.equal(grid.step, 2, 'a refused write changes nothing')
  grid.remove()
  grid.remove()
  assert.deepEqual([guides.visibleInstances(), guides.held], [0, 0], 'removed, nothing held')
  guides.grid()
  guides.clear()
  assert.equal(guides.held, 0, "a page's clear takes its grids too")
})

test('a world with no guide shown encodes no guide pass, a grid shown encodes one', async () => {
  const { device, encoder, renderPipelines, draws, passDescriptors, bindGroups } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  askGuidePass(rt, device)
  assert.equal(rt.gpu.guides, undefined, 'no guide held: no pass')
  const grid = guides.grid().setVisible(false)
  assert.deepEqual(frameFamilies({ guides }), [], 'a hidden grid waits for no code')
  askGuidePass(rt, device)
  const pass = rt.gpu.guides!
  assert.ok(pass, 'a grid held: the pass made')
  await pipelinesSettled(device)
  assert.ok(
    renderPipelines.some((p) => p.fragment!.entryPoint === 'gridMain'),
    'its program compiled before it shows',
  )
  assert.equal(encodeImage(pass, encoder, guides, DOWN), false, 'hidden: nothing encoded')
  assert.equal(passDescriptors.length, 0)
  grid.setVisible(true)
  assert.deepEqual(frameFamilies({ guides }), ['guides'])
  assert.equal(encodeImage(pass, encoder, guides, DOWN), true)
  assert.equal(passDescriptors.length, 1, 'one pass over the image')
  assert.deepEqual(
    draws.map((d) => [d.vertexCount, d.instanceCount]),
    [[3, 1]],
    'one triangle over the screen, no line geometry',
  )
  const [scene] = renderPipelines.filter((p) => p.fragment!.entryPoint === 'gridMain')
  assert.equal(scene!.depthStencil, undefined, 'tested against the scene depth, none written')
  assert.equal(
    [...scene!.fragment!.targets][0]!.blend?.color.srcFactor,
    'one',
    'premultiplied over',
  )
  assert.equal([...bindGroups.at(-1)!.entries].length, 2, 'its view and the scene depth')
  grid.remove()
  assert.equal(encodeImage(pass, encoder, guides, DOWN), false, 'removed: no pass')
})

test('a grid alone asks its own program, in its layer, and never the lines’ for the first image', async () => {
  const { device, renderPipelines } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  guides.grid({ foreground: true })
  askGuidePass(rt, device)
  let linesAsked = 0
  rt.gpu.guides!.askShown = () => void linesAsked++
  askGuidePass(rt, device)
  await pipelinesSettled(device)
  const entries = renderPipelines.map((p) => p.fragment!.entryPoint)
  assert.ok(entries.includes('gridForeground'), 'the foreground grid’s program made ahead')
  assert.equal(linesAsked, 0, 'no other guide shown: the first image waits for no lines’ program')
})

test('a grid of a camera no view looks through has its program made ahead, nothing waiting for it', async () => {
  const { device, renderPipelines } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  guides.grid({ foreground: true, camera: {} as never })
  askGuidePass(rt, device)
  await pipelinesSettled(device)
  assert.ok(
    renderPipelines.some((p) => p.fragment!.entryPoint === 'gridForeground'),
    'its layer’s program started',
  )
})

test('a grid removed gives its uniform back with no image drawn after it', async () => {
  const { device, encoder } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] }).setVisible(false)
  const grid = guides.grid()
  askGuidePass(rt, device)
  await pipelinesSettled(device)
  const pass = rt.gpu.guides!
  const before = pass.bytes
  encodeImage(pass, encoder, guides, DOWN)
  assert.ok(pass.bytes > before, 'drawn: its uniform made')
  grid.remove()
  askGuidePass(rt, device)
  assert.equal(pass.bytes, before, 'removed, no guide shown: given back without an image')
})

test('a grid that was the only guide gives its uniform back once removed', async () => {
  const { device, encoder } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  const grid = guides.grid()
  askGuidePass(rt, device)
  await pipelinesSettled(device)
  const pass = rt.gpu.guides!
  encodeImage(pass, encoder, guides, DOWN)
  assert.ok(pass.bytes > 0, 'drawn: its uniform made')
  grid.remove()
  assert.equal(guides.held, 0, 'nothing held any more')
  askGuidePass(rt, device)
  assert.equal(pass.bytes, 0, 'given back though the set holds nothing')
})

test('with the guides module off the grid is held as declared and none is drawn', (t) => {
  const { guides, page } = worldOf(t)
  const grid = guides.grid({ step: 0.25 })
  page.set('guides', false)
  assert.equal(guides.visibleInstances(), 0, 'none drawn')
  assert.deepEqual(frameFamilies({ guides }), [], 'no code asked')
  const rt = { context: { guides }, gpu: {}, run: {} } as never as WebgpuPagesRuntime
  askGuidePass(rt, fakeDevice().device)
  assert.equal(rt.gpu.guides, undefined, 'no pass made')
  grid.step = 3
  assert.deepEqual([grid.step, grid.visible, guides.held], [3, true, 1], 'held as declared')
  page.set('guides', true)
  assert.equal(guides.visibleInstances(), 1, 'drawn again as it stands')
})

test('the grid holds no vertex against the ceiling and its cost does not grow with its extent', async () => {
  const { device, encoder, draws, buffers, writes } = recorder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  await pipelinesSettled(device)
  const grid = guides.grid()
  encodeImage(pass, encoder, guides, DOWN)
  await pipelinesSettled(device)
  // Generated sizes of the world: a step from a millimetre to a kilometre, every count of sizes.
  for (const [step, levels] of [
    [0.001, 1],
    [0.5, 5],
    [1000, 8],
  ] as const) {
    Object.assign(grid, { step, levels })
    const [made, written] = [buffers.length, writes.length]
    draws.length = 0
    encodeImage(pass, encoder, guides, { size: [1920, 1080], camera: DOWN_VIEW })
    assert.equal(guides.vertexCount, 2, 'the segment alone counts')
    assert.ok(guides.ceiling === GUIDE_VERTEX_CEILING)
    assert.deepEqual(draws[0], { ...draws[0], vertexCount: 3, instanceCount: 1 })
    assert.equal(buffers.length, made, 'nothing made again')
    const sizes = writes.slice(written).map((w) => w.data.length)
    assert.deepEqual(
      sizes,
      [GRID_UNIFORM_FLOATS, GUIDE_UNIFORM_FLOATS],
      "the grid's and the segment's view, each of a fixed size",
    )
  }
})
