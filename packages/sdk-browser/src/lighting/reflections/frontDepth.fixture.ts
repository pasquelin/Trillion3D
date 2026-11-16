import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createProgramGroups } from '../../gpu/bind/programGroups.ts'
import { createFrontLayer } from './frontLayer.ts'

/** A view's reflection as the transparent passes read it: its device, its front layer, a texel of each target on a
 *  kit device, and the forward programs' group. */
export function reflectionFront() {
  const { device } = fakeDevice()
  return { device, front: createFrontLayer(device, 1, 1, false), forward: createProgramGroups() }
}

/** An 8 × 4 view's front layer on a kit device, as a release test reads it: the device's record,
 *  the layer, the view's bytes it counts, and the front's depth its passes begin over. */
export function frontLayerRig() {
  const gpu = fakeDevice()
  const { device } = gpu
  const layer = createFrontLayer(device, 8, 4, true)
  const bytes = { targetBytes: 0 }
  const front = device
    .createTexture({ size: [8, 4], format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  return { gpu, device, layer, bytes, front }
}
