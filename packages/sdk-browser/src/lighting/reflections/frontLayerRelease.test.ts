// The sampled lighting's light of the front layer given back at its module's stop
// (`FrontLayer.releaseLit`): the traced radiance, twice the view tall while that lighting lights the
// layer, made a texel again — the doubled texture retired, destroyed once no image may name it, its
// bytes taken off the view's count —; a layer that holds no doubled texture gives back nothing, and
// the next pass that writes the lit layer makes it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { frontLayerRig } from './frontDepth.fixture.ts'

installGpuGlobals()

/** The texture under a view the fake device made. */
type Made = { width: number; height: number }
const textureOf = (view: GPUTextureView) => (view as unknown as { texture: Made }).texture

test("the front layer's doubled radiance is given back a texel, retired, its bytes taken off; made again by the next lit pass", () => {
  const { gpu, device, layer, bytes, front } = frontLayerRig()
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

test("the front layer's count comes back to the same bytes after each lit cycle, given back or not", () => {
  const { layer, bytes, front } = frontLayerRig()
  // A reflecting layer's pass (outputs 1), then the lit one's (outputs 3), the sampled lighting's stop
  // (`releaseLit`), a reflecting pass again: the count each growth adds is the new texture's bytes
  // past the old one's, never past a texel.
  let stamp = 0
  layer.begin(++stamp, front, 1, bytes)
  layer.begin(++stamp, front, 3, bytes)
  const lit = bytes.targetBytes
  // The doubled radiance (8 × 8 of 16 bytes) is the view's (8 × 4) twice: half of it past the view's.
  const doubled = 8 * 4 * 16
  for (let cycle = 0; cycle < 3; cycle++) {
    layer.releaseLit(bytes)
    layer.begin(++stamp, front, 1, bytes)
    // The lit layer's surface and lobes stay held: only the radiance went back to the view's size.
    assert.equal(lit - bytes.targetBytes, doubled, `cycle ${cycle}: after the stop`)
    layer.begin(++stamp, front, 3, bytes)
    assert.equal(bytes.targetBytes, lit, `cycle ${cycle}: lit again`)
    // A reflecting pass after a lit one with no stop between: the doubled radiance remade at the
    // view's size, its bytes taken off.
    layer.begin(++stamp, front, 1, bytes)
    assert.equal(lit - bytes.targetBytes, doubled, `cycle ${cycle}: reflecting after lit`)
    layer.begin(++stamp, front, 3, bytes)
  }
})

test('a layer the sampled lighting never lit gives back nothing', () => {
  const { layer, bytes, front } = frontLayerRig()
  // A reflecting layer's pass (outputs 1): the radiance at the view's size.
  layer.begin(1, front, 1, bytes)
  const traced = textureOf(layer.views.traced)
  assert.equal(layer.releaseLit(bytes), false)
  assert.equal(textureOf(layer.views.traced), traced, 'its radiance kept')
})
