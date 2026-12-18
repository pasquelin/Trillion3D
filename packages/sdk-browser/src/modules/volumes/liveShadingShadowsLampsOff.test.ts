// The volumes' shadows while the lights are off (`WebgpuLightState.lampsOn`): no light has a map to
// make, whatever slice the last plan left it, so no map is built for a light that shines not; on
// again, the sun has its map.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  DENSITY_VOLUME_RULES,
  type DensityVolumeField,
} from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { LIGHT_KIND } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { State } from './liveShadingState.ts'
import { shadowSetup } from './liveShadingShadows.ts'

installGpuGlobals()

test('the lights off: no light of the volumes has a map to make; on again, the sun has', () => {
  const { device } = fakeDevice()
  const beer = device.createTexture({
    size: [1, 1],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const held = {
    device,
    buffers: new Map(),
    scene: { standBeer: beer, standBeerOut: new Map([['rgba16float', beer]]) },
  } as unknown as State
  // A sun that casts shadows, sliced by the last plan.
  const store = {
    count: 1,
    ids: ['sun'],
    kindOf: () => LIGHT_KIND.directional,
    sliceOf: () => 0,
    light: () => ({ castsShadow: true }),
  }
  const rt = { lights: { store, lampsOn: true } } as unknown as WebgpuPagesRuntime
  const settings = (field: DensityVolumeField) =>
    field === 'densityVolumesShadows' ? 1 : Number(DENSITY_VOLUME_RULES[field].default)
  const placed = [{ toWorld: [], centre: [0, 0, 0], extent: [1, 1, 1] }]
  const lights = () => shadowSetup(held, device, rt, placed, settings, 'rgba16float').lights.length
  assert.equal(lights(), 1, 'on: the sun has its map')
  rt.lights.lampsOn = false
  assert.equal(lights(), 0, 'off: none')
  rt.lights.lampsOn = true
  assert.equal(lights(), 1, 'on again: the sun')
})
