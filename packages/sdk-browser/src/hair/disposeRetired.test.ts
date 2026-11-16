// The strands' own passes give back what an image being encoded may still name retired with that
// image, never destroyed at once — the debug views' panels and the custom depth's rule —, so a
// stop of the strands outside a frame, or a debug view closed while an image is encoded, binds
// nothing destroyed; once no image may name them, they go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../gpu/core/frameRetire.ts'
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
  depth.encode(device, device.createCommandEncoder(), {} as HairTiles, {} as HairNodes, targets, [4, 4], 0.5)
  // An image being encoded, which may name all of them.
  openEncoder(device, () => device.createCommandEncoder())
  panels.dispose()
  depth.dispose()
  assert.equal(gpu.destroyed.length, 0, 'none destroyed while an image may name it')
  destroyAllRetired(device)
  const labels = gpu.destroyed.map(({ label }) => label ?? '')
  assert.ok(labels.some((label) => label.endsWith('debug panels atlas')), 'the panels given back')
  assert.ok(labels.some((label) => label.endsWith('rule')), "the custom depth's rule given back")
})
