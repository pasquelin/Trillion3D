import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createClosureSides } from './closureSides.ts'

/** The closure sides of an 8 × 4 view that records two closures, on a kit device, as a release test
 *  reads them: the device, the sides over a reflection target of two layers a closure, and the one
 *  side they hold, the second closure's. */
export function closureSidesRig() {
  const { device } = fakeDevice()
  const target = device.createTexture({
    size: [8, 4, 4],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const closureSides = createClosureSides(device, 8, 4, 2, target, 2)
  return { device, closureSides, side: closureSides.sides[0]! }
}
