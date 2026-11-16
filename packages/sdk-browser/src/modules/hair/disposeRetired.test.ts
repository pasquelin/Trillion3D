// The strands' own passes give back what an image being encoded may still name retired with that
// image, never destroyed at once — the debug views' panels and lines, the custom depth's rule and
// the curve raster's parameters —, so a stop of the strands outside a frame, or a debug view closed
// while an image is encoded, binds nothing destroyed; once no image may name them, they go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { hairStrandsFixture, parseHairStrands } from '../../../../sdk-core/src/hair/kit.fixture.ts'
import { createRenderCurve } from './renderCurve/renderCurvePass.ts'
import { renderCurveCommon } from './renderCurve/renderCurveMath.ts'
import { createHairScene } from './scene.ts'
import { createDebugLinesGpu } from './debugLinesPass.ts'
import { createDebugPanelsGpu } from './debugPanelsPass.ts'
import { createHairCustomDepth } from './customDepthPass.ts'
import type { HairNodes } from './compactionPass.ts'
import type { HairTiles } from './tilesPass.ts'

test("the debug views' panels and the custom depth's rule are retired with the image that may name them", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const panels = createDebugPanelsGpu(device)
  const image = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM })
  const depth = createHairCustomDepth(device, image)
  // An image drawn into the custom depth makes its rule; its pipeline still compiles, so no tile is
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
    "the custom depth's rule given back",
  )
})

test("the curve raster's parameters are retired with the image that may name them", async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  // One strand of three points along y, an instance of its groom, drawn into an image of 8 × 8.
  const strands = parseHairStrands(
    hairStrandsFixture([{ id: 0, curves: [[0, 0, 0, 0, 0.1, 0, 0, 0.2, 0]] }]),
  )
  const scene = createHairScene(device, strands)
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const source = {
    scene,
    viewProjection: identity,
    projection: identity,
    perspective: true,
    eye: [0, 0, 5],
  }
  const common = renderCurveCommon(8, 8, 1, 1, 0, 1024)
  const curves = createRenderCurve(device)
  // The first image asks the stages' pipelines; the one after they landed makes the parameters.
  const depth = {} as GPUTextureView
  curves.encode(device.createCommandEncoder(), common, depth, source)
  await pipelinesSettled(device)
  curves.encode(device.createCommandEncoder(), common, depth, source)
  const parameters = () =>
    gpu.destroyed.filter(({ label }) => (label ?? '').endsWith('curve raster parameters')).length
  openEncoder(device, () => device.createCommandEncoder())
  curves.dispose()
  assert.equal(parameters(), 0, 'not destroyed while an image may name them')
  destroyAllRetired(device)
  assert.equal(parameters(), 1, 'destroyed once no image may')
})

test('the debug lines pass every instrument draws its text with is retired with the image that may name it', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const lines = createDebugLinesGpu(device)
  const made = gpu.buffers.length
  assert.ok(made > 0, 'its buffers made with it')
  openEncoder(device, () => device.createCommandEncoder())
  lines.dispose(device)
  assert.equal(gpu.destroyed.length, 0, 'none destroyed while an image may name it')
  destroyAllRetired(device)
  assert.equal(gpu.destroyed.length, made, 'all destroyed once no image may')
})

test('the debug lines and panels given back where the owner holds no device go at once', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const lines = createDebugLinesGpu(device)
  const panels = createDebugPanelsGpu(device)
  const made = gpu.buffers.length
  openEncoder(device, () => device.createCommandEncoder())
  lines.dispose(undefined)
  panels.dispose(undefined)
  assert.equal(gpu.destroyed.length, made, 'no device to retire on: all destroyed now')
})
