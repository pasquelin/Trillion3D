// The sampled lighting's light of the front layer given back at its module's stop
// (`FrontLayer.releaseLit`): the traced radiance, twice the view tall while that lighting lights the
// layer, made a texel again — the doubled texture retired, destroyed once no image may name it, its
// bytes taken off the view's count —; a layer that holds no doubled texture gives back nothing, and
// the next pass that writes the lit layer makes it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { createFrontLayer } from './frontLayer.ts'

installGpuGlobals()

/** The texture under a view the fake device made. */
type Made = { width: number; height: number }
const textureOf = (view: GPUTextureView) => (view as unknown as { texture: Made }).texture

test("the front layer's doubled radiance is given back a texel, retired, its bytes taken off; made again by the next lit pass", () => {
  const gpu = fakeDevice()
  const { device } = gpu
  const layer = createFrontLayer(device, 8, 4, true)
  const bytes = { targetBytes: 0 }
  const front = device
    .createTexture({ size: [8, 4], format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  // The lit layer's pass (outputs 3): the radiance twice the view tall.
  layer.begin(1, front, 3, bytes)
  const doubled = textureOf(layer.views.traced)
  assert.deepEqual([doubled.width, doubled.height], [8, 8])
  const counted = bytes.targetBytes
  assert.equal(layer.releaseLit(bytes), true)
  const kept = textureOf(layer.views.traced)
  assert.deepEqual([kept.width, kept.height], [1, 1], 'a texel again')
  assert.ok(bytes.targetBytes < counted, 'its bytes taken off')
  assert.equal(gpu.destroyed.includes(doubled as never), false, 'retired, not destroyed at once')
  destroyRetired(device)
  assert.equal(gpu.destroyed.includes(doubled as never), true, 'destroyed once retired')
  assert.equal(layer.releaseLit(bytes), false, 'nothing more to give back')
  layer.begin(2, front, 3, bytes)
  const again = textureOf(layer.views.traced)
  assert.deepEqual([again.width, again.height], [8, 8], 'made again by the next lit pass')
  assert.notEqual(again, doubled)
})

test('a layer the sampled lighting never lit gives back nothing', () => {
  const gpu = fakeDevice()
  const layer = createFrontLayer(gpu.device, 8, 4, true)
  const bytes = { targetBytes: 0 }
  const front = gpu.device
    .createTexture({ size: [8, 4], format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  // A reflecting layer's pass (outputs 1): the radiance at the view's size.
  layer.begin(1, front, 1, bytes)
  const traced = textureOf(layer.views.traced)
  assert.equal(layer.releaseLit(bytes), false)
  assert.equal(textureOf(layer.views.traced), traced, 'its radiance kept')
})
