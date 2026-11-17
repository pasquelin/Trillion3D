// The curve raster's compose lays its image on the lit one and lets go of that lit image once its
// pass is encoded: its descriptor is a record of the module, which outlives the session.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { composeBinds, encodeCurveDrawingCompose } from './composePass.ts'

test('the compose holds no lit image past its pass', async () => {
  const { device, land } = gatedDevice()
  const passes: GPURenderPassDescriptor[] = []
  const pass = { setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }
  const encoder = {
    beginRenderPass: (descriptor: GPURenderPassDescriptor) => (passes.push(descriptor), pass),
  } as unknown as GPUCommandEncoder
  const view = () =>
    // Bound as a texture (`TEXTURE_BINDING`).
    device.createTexture({ size: [4, 4], format: 'rgba16float', usage: 0x04 }).createView()
  const binds = composeBinds()
  const curves = view(),
    target = view()
  encodeCurveDrawingCompose(device, encoder, binds, curves, target)
  await land()
  encodeCurveDrawingCompose(device, encoder, binds, curves, target)
  assert.equal(passes.length, 1, 'drawn once its program landed')
  const [laid] = [...passes[0]!.colorAttachments]
  assert.equal(laid?.view, undefined, 'the lit image not held past the pass')
})
