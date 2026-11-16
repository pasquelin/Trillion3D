// The deep shadows an image drew list the lights that drew some, the image's alone
// (`HairDeepShadows.lights`): an image with fewer than the one before cuts the list, where it stood
// as long as the atlas has slots and a reader past the image's count read an image before's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxSphereOf } from './boxSphere.ts'
import {
  deepShadowOffset,
  deepShadowSlots,
  drawnOf,
  writeDeepLightMaps,
  type HairDeepShadowSet,
} from './deepShadowPass.ts'

type Frame = Parameters<typeof writeDeepLightMaps>[2]

test("the lights an image's deep shadows list are the image's alone", () => {
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const set = { stride: 256, slotMaps: {}, maskLights: {} } as unknown as HairDeepShadowSet
  const sun = {
    directional: true,
    vector: [0, -1, 0],
    layerDistribution: 0.5,
    range: 0,
    lightChannels: 1,
  }
  const settings = { kernelType: 0, resolution: 64, densityScale: 1, depthBiasScale: 1 }
  const groups = [
    { supportsVoxelization: true, bounds: boxSphereOf([0, 0, 0, 1, 1, 1]) },
  ] as unknown as Parameters<typeof deepShadowSlots>[0]
  const drawn = drawnOf(set)
  const image = (count: number) => {
    const frame = { settings, lights: Array.from({ length: count }, () => sun) } as unknown as Frame
    writeDeepLightMaps(device, set, frame, deepShadowSlots(groups, frame.lights), drawn)
  }
  image(2)
  assert.deepEqual(
    drawn.lights.map(({ light, offset }) => [light, offset]),
    [
      [0, 0],
      [1, 256],
    ],
  )
  image(1)
  assert.equal(drawn.lights.length, 1, 'cut to the image')
  assert.equal(deepShadowOffset(drawn, 1), undefined, 'the light of the image before drew none')
  image(2)
  assert.equal(deepShadowOffset(drawn, 1), 256, 'listed again once it draws')
})
