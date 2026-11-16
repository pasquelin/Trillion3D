// The volumetric lightmap's sample spheres: their settings and the program.
import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { VOLUMETRIC_LIGHTMAP_RULES } from '../../../../sdk-core/src/contracts/volumetricLightmapOptions.ts'
import {
  VISUALIZE_VIEWER_WORDS,
  VLM_VISUALIZE_WGSL,
  visualizeInstances,
  visualizeQuadIndices,
} from './visualizeWgsl.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { encodeVolumetricLightmapVisualize } from './visualize.ts'
import { visualizeStateOf } from './visualizeState.ts'

// The spheres unticked mid-encode (or the lightmap lost) give their viewer's block back retired on
// the image's device: the image open may still name it. Caught: the release with no device, which
// destroys the block at once under that image.
test('the spheres let go mid-encode retire their block till the image that may name it settles', () => {
  const { device, destroyed } = fakeDevice()
  const rt = { context: {}, gpu: {}, volumetricLightmap: undefined } as never
  const { buffer } = visualizeStateOf(rt, device).block
  const image = openEncoder(device, () => device.createCommandEncoder())
  encodeVolumetricLightmapVisualize(rt, device, image, undefined as never)
  assert.equal(destroyed.includes(buffer), false, 'standing while the image is open')
  destroyRetired(device, image)
  assert.equal(destroyed.includes(buffer), true, 'destroyed once it settled')
})

test('the sample spheres default to the reference', () => {
  const s = resolveSettings(VOLUMETRIC_LIGHTMAP_RULES, {})
  assert.equal(s.volumetricLightmapVisualize, false)
  assert.equal(s.volumetricLightmapVisualizeRadiusScale, 0.01)
  assert.equal(s.volumetricLightmapVisualizeMinScreenFraction, 0.001)
})

test('the program draws unlit surfaces from the lightmap in group 1', () => {
  assert.doesNotMatch(VLM_VISUALIZE_WGSL, /frag_depth/)
  assert.match(VLM_VISUALIZE_WGSL, /@location\(1\) flags:u32/)
  assert.match(VLM_VISUALIZE_WGSL, /@group\(1\) @binding\(0\) var<uniform> vlmView/)
  assert.equal(VISUALIZE_VIEWER_WORDS, 32)
})

test('eight quads an instance: forty-eight indices over thirty-two vertices, and the instances that cover the samples', () => {
  const indices = visualizeQuadIndices()
  assert.equal(indices.length, 48)
  assert.equal(maxOf(indices), 31)
  assert.deepEqual([...indices.slice(0, 6)], [0, 1, 2, 2, 1, 3])
  assert.deepEqual([...indices.slice(42)], [28, 29, 30, 30, 29, 31])
  assert.equal(visualizeInstances(64), 8)
  assert.equal(visualizeInstances(65), 9)
  assert.equal(visualizeInstances(2 ** 31), Math.ceil(0x1fffffff / 8))
  assert.match(VLM_VISUALIZE_WGSL, /instance\*8u\+vertex\/4u/)
})
