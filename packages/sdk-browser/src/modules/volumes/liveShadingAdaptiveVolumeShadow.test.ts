// The adaptive volumetric shadow map of the live shading: its build kernel, its read and the layout of its blocks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { DENSITY_VOLUME_RULES } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { HV_ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL } from './liveShadingAdaptiveVolumeShadowWgsl.ts'
import { ADAPTIVE_VOLUME_SHADOW_READ_WGSL } from './volumetricShadow/adaptiveVolumeShadowReadWgsl.ts'
import {
  ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN,
  adaptiveVolumeShadowBlockLayout,
  adaptiveVolumeShadowListBytes,
  fitAdaptiveVolumeShadowResolution,
} from './volumetricShadow/adaptiveVolumeShadowBlockPlan.ts'

test('the options keep the reference defaults', () => {
  assert.equal(DENSITY_VOLUME_RULES.densityVolumesShadowsType.default, 1)
  assert.equal(DENSITY_VOLUME_RULES.densityVolumesHardwareRayTracing.default, false)
})

test('the build keeps the reference steps: first sample, error test, stitch, last sample at the last extinction', () => {
  const text = wgslModule(HV_ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL)
  assert.match(text, /fn hvAdaptiveVolumeShadowShadowMain\(/)
  assert.match(text, /adaptiveVolumeShadowAddSample\(adaptiveVolumeShadowSample\(worldT,grey\),pixel,&prevElement,&element\)/)
  assert.match(
    text,
    /absoluteError>adaptiveVolumeShadowParams\.absoluteError&&relativeError>adaptiveVolumeShadowParams\.relativeError/,
  )
  assert.match(text, /adaptiveVolumeShadowSample\(lastWorldT,/)
  assert.match(text, /adaptiveVolumeShadowListSetNext\(last,ADAPTIVE_VOLUME_SHADOW_NULL\)/)
  assert.equal(text.includes('`'), false)
})

test('the read searches the second level and never fits an infinite rate', () => {
  const text = wgslModule(ADAPTIVE_VOLUME_SHADOW_READ_WGSL)
  assert.match(text, /while\(high-low>1\)/)
  assert.match(text, /max\(b\.tau\*adaptiveVolumeShadowSafeRcp\(a\.tau\),1\.0e-30\)/)
  assert.equal(text.includes('`'), false)
})

test('a block starts and ends at multiples of 64 words, the atlas after the indirection entries', () => {
  const layout = adaptiveVolumeShadowBlockLayout(10, 6, 8)
  assert.equal(layout.texels, 16 * 16 * 6)
  assert.equal(layout.indirectionBytes, layout.texels * 16)
  assert.equal(layout.atlasStart % ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN, 0)
  assert.ok(layout.atlasStart >= 64 + layout.texels * 4)
  assert.equal(layout.words, layout.atlasStart + layout.texels * 12)
})

test('the resolution is halved while the lists or the pack would not fit', () => {
  assert.equal(fitAdaptiveVolumeShadowResolution(512, [1], 8, 1e12, 3), 512)
  const fit = fitAdaptiveVolumeShadowResolution(512, [6, 6], 8, 128 * 1024 * 1024, 4)
  assert.ok(fit < 512 && fit >= 16)
  assert.ok(adaptiveVolumeShadowListBytes(fit, 6, 8) <= 128 * 1024 * 1024)
  assert.equal(fitAdaptiveVolumeShadowResolution(512, [6], 8, 1, 3), 16)
})

test('a program of each variant declares its extra buffer, and the plain one a march that visits no voxel', async () => {
  const { DENSITY_VOLUME_SHADERS: shaders } =
    await import('../../gpu/core/engineShaders.densityVolumes.fixture.ts')
  assert.match(
    shaders.DENSITY_VOLUME_BOXES,
    /@binding\(57\) var<storage,read> hvBoxes:array<u32>/,
  )
  assert.match(
    shaders.DENSITY_VOLUME_BOXES,
    /fn hvNextVoxelSpan\(origin:vec3f,direction:vec3f,tMin:f32,tMax:f32\)->vec2f\{\n/,
  )
  assert.match(
    shaders.DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_BUILD,
    /@binding\(58\) var<storage,read_write> adaptiveVolumeShadowList/,
  )
  assert.match(shaders.DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_BUILD, /fn hvAdaptiveVolumeShadowShadowMain\(/)
  assert.match(shaders.DENSITY_VOLUME, /return vec2f\(0\.0,-1\.0\);/)
  assert.equal(shaders.DENSITY_VOLUME.includes('hvBoxes'), false)
  assert.equal(shaders.DENSITY_VOLUME.includes('hvAdaptiveVolumeShadowShadowMain'), false)
})
