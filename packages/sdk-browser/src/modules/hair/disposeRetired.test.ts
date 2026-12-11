// The strands' own passes give back what an image being encoded may still name retired with that
// image, never destroyed at once — the debug views' panels and lines, the marked depth's rule and
// the curve raster's parameters —, so a stop of the strands outside a frame, or a debug view closed
// while an image is encoded, binds nothing destroyed; once no image may name them, they go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { hairStrandsFixture, parseHairStrands } from '../../../../sdk-core/src/hair/kit.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createCurveDrawing, type CurveDrawing } from './curveDrawing/curveDrawingPass.ts'
import { curveDrawingCommon } from './curveDrawing/curveDrawingMath.ts'
import { createHairScene } from './scene.ts'
import { createDebugLinesGpu } from './debugLinesPass.ts'
import { createDebugPanelsGpu } from './debugPanelsPass.ts'
import { createHairMarkedDepth } from './markedDepthPass.ts'
import type { HairNodes } from './compactionPass.ts'
import type { HairTiles } from './tilesPass.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

test("the debug views' panels and the marked depth's rule are retired with the image that may name them", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const panels = createDebugPanelsGpu(device, NO_GATE)
  const image = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM })
  const depth = createHairMarkedDepth(device, image)
  // An image drawn into the marked depth makes its rule; its pipeline still compiles, so no tile is
  // drawn and the tiles, nodes and targets are never read.
  const targets = {} as Parameters<typeof depth.encode>[4]
  depth.encode(
    device,
    device.createCommandEncoder(),
    {} as HairTiles,
    {} as HairNodes,
    targets,
    [4, 4],
    0.5,
  )
  // An image being encoded, which may name all of them.
  openEncoder(device, () => device.createCommandEncoder())
  panels.dispose(device)
  depth.dispose()
  assert.equal(gpu.destroyed.length, 0, 'none destroyed while an image may name it')
  destroyAllRetired(device)
  const labels = gpu.destroyed.map(({ label }) => label ?? '')
  assert.ok(
    labels.some((label) => label.endsWith('debug panels atlas')),
    'the panels given back',
  )
  assert.ok(
    labels.some((label) => label.endsWith('rule')),
    "the marked depth's rule given back",
  )
})

/** One image `curves` draws: one strand of three points along y, an instance of its groom, into an
 *  image of 8 × 8. The first image asks the stages' pipelines; the one after they landed makes the
 *  parameters, the targets and the groups. The strands' scene, weakly: nothing else holds it. */
async function drawnImage(device: GPUDevice, curves: CurveDrawing) {
  const strands = parseHairStrands(
    hairStrandsFixture([{ id: 0, curves: [[0, 0, 0, 0, 0.1, 0, 0, 0.2, 0]] }]),
  )
  const scene = createHairScene(device, strands)
  const identity = Array.from(IDENTITY_MATRIX4)
  const source = {
    scene,
    viewProjection: identity,
    projection: identity,
    perspective: true,
    eye: [0, 0, 5],
  }
  const common = curveDrawingCommon(8, 8, 1, 1, 0, 1024)
  const depth = {} as GPUTextureView
  curves.encode(device.createCommandEncoder(), common, depth, source)
  await pipelinesSettled(device)
  curves.encode(device.createCommandEncoder(), common, depth, source)
  return new WeakRef(scene)
}

test("the curve raster's parameters are retired with the image that may name them", async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const curves = createCurveDrawing(device)
  await drawnImage(device, curves)
  const parameters = () =>
    gpu.destroyed.filter(({ label }) => (label ?? '').endsWith('curve raster parameters')).length
  openEncoder(device, () => device.createCommandEncoder())
  curves.dispose()
  assert.equal(parameters(), 0, 'not destroyed while an image may name them')
  destroyAllRetired(device)
  assert.equal(parameters(), 1, 'destroyed once no image may')
})

// Released — an image with no curve raster —, its stages' groups go with what they named, where
// their identities kept the targets, the scene's clusters (and through them the strands' scene),
// the scene's depth and the output's view reached while the view lived.
test('the curve raster given back holds none of what its groups named', async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const curves = createCurveDrawing(device)
  const scene = await drawnImage(device, curves)
  assert.ok(curves.output, 'drawn, its groups made')
  curves.release()
  assert.ok(
    await collectUntil(() => scene.deref() === undefined),
    "the strands' scene the groups named let go",
  )
  assert.equal(curves.output, undefined, 'the raster still held, drawing nothing')
})

/** The debug lines' pass made on a fake device. */
function debugLines() {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const lines = createDebugLinesGpu(device, NO_GATE)
  return { gpu, device, lines }
}

test('the debug lines pass every instrument draws its text with is retired with the image that may name it', () => {
  const { gpu, device, lines } = debugLines()
  const made = gpu.buffers.length
  assert.ok(made > 0, 'its buffers made with it')
  openEncoder(device, () => device.createCommandEncoder())
  lines.dispose(device)
  assert.equal(gpu.destroyed.length, 0, 'none destroyed while an image may name it')
  destroyAllRetired(device)
  assert.equal(gpu.destroyed.length, made, 'all destroyed once no image may')
})

test('the debug lines and panels given back where the owner holds no device go at once', () => {
  const { gpu, device, lines } = debugLines()
  const panels = createDebugPanelsGpu(device, NO_GATE)
  const made = gpu.buffers.length
  openEncoder(device, () => device.createCommandEncoder())
  lines.dispose(undefined)
  panels.dispose(undefined)
  assert.equal(gpu.destroyed.length, made, 'no device to retire on: all destroyed now')
})
