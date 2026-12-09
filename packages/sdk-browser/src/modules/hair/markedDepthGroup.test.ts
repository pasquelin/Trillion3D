// The marked depth gives its rule back with a `dispose` and makes another at its next image: the rule is part of what its
// group is kept for (`markedDepthBinds`), so that image binds the new rule — where the group made for the first, kept while
// the tiles, the samples and the targets stayed, went on binding the rule given back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import type { HairNodes } from './compactionPass.ts'
import { createHairMarkedDepth } from './markedDepthPass.ts'
import type { HairTiles } from './tilesPass.ts'
import { HAIR_ALL_TILES_DRAW } from './visibilityMath.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('after a dispose, the marked depth binds the rule made again, not the one given back', async () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const storage = (size: number, usage = 0) =>
    device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | usage })
  const image = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM })
  const tiles = {
    data: storage(64),
    drawArgs: storage(HAIR_ALL_TILES_DRAW + 16, GPUBufferUsage.INDIRECT),
  } as unknown as HairTiles
  const nodes = { nodeData: storage(64) } as unknown as HairNodes
  const texture = device.createTexture({
    size: [4, 4],
    format: 'r32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const targets = { nodeIndexView: texture.createView(), coverageView: texture.createView() }
  const depth = createHairMarkedDepth(device, image)
  /** The rule the group of the next image's draw binds, once the pipeline compiled. */
  async function boundRule() {
    for (let round = 0; round < 8; round++) {
      const drawn = gpu.draws.length
      depth.encode(device, device.createCommandEncoder(), tiles, nodes, targets, [4, 4], 0.5)
      if (gpu.draws.length > drawn) {
        const group = gpu.draws.at(-1)!.groups[0] as GPUBindGroupDescriptor
        const rule = [...group.entries].find((entry) => entry.binding === 5)
        return (rule!.resource as GPUBufferBinding).buffer
      }
      await pipelinesSettled(device)
      await turns(1)
    }
    return assert.fail('the marked depth never drew')
  }
  const first = await boundRule()
  depth.dispose()
  // Retired with the image that may name it, then gone once none may.
  destroyAllRetired(device)
  assert.ok(gpu.destroyed.includes(first), 'the dispose gave the first rule back')
  const second = await boundRule()
  assert.notEqual(second, first, 'a rule made again')
  assert.ok(!gpu.destroyed.includes(second), 'the group names the live rule')
})

test('the marked depth given back names neither its depth nor what its group bound', () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const image = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM })
  const depth = createHairMarkedDepth(device, image)
  // An image whose pipeline still compiles: the pass clears the depth and draws no tile. The pass's
  // descriptor read as the marked depth hands it, where the device's records keep a copy taken at
  // the call (`taking`).
  const targets = {} as Parameters<typeof depth.encode>[4]
  const recorded = device.createCommandEncoder()
  const begun: { pass?: GPURenderPassDescriptor } = {}
  const encoder = {
    beginRenderPass: (descriptor: GPURenderPassDescriptor) =>
      recorded.beginRenderPass((begun.pass = descriptor)),
  } as unknown as GPUCommandEncoder
  depth.encode(device, encoder, {} as HairTiles, {} as HairNodes, targets, [4, 4], 0.5)
  assert.ok(begun.pass?.depthStencilAttachment?.view, 'the image cleared its depth')
  depth.release()
  assert.equal(depth.view, undefined, 'the texture given back')
  assert.equal(
    begun.pass?.depthStencilAttachment?.view,
    undefined,
    "the pass's depth names the retired view no more",
  )
})
