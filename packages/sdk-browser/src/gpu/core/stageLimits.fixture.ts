import assert from 'node:assert/strict'
import { limitOf, stageBindingCounts } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { BLEND_TEXTURE_FEATURES } from './stageStorage.ts'

/** Every stage of every layout of `layouts` within WebGPU's defaults (`limitOf`, the kit device's
 *  one table), each kind; `where` names the programs. */
export function withinDefaults(layouts: GPUPipelineLayoutDescriptor[], where: string) {
  assert.ok(layouts.length > 0, `${where}: built`)
  for (const layout of layouts)
    for (const { limit, kind, count } of stageBindingCounts(layout)) {
      const max = limitOf(limit)
      assert.ok(count <= max, `${where}: ${count} ${kind}, past ${max}`)
    }
}

/** The storage buffers a compute stage of the pipeline layout `layout` binds. */
export const storageBufferCount = (layout: GPUPipelineLayoutDescriptor) =>
  stageBindingCounts(layout).find(
    ({ limit, kind }) => limit === 'maxStorageBuffersPerShaderStage' && kind.endsWith('Compute'),
  )?.count

/** The sampled textures a fragment stage binds with every feature of the blends' list past WebGPU's
 *  default (`BLEND_TEXTURE_FEATURES`): a device that grants them all, the sorted translucency's
 *  collect depth among them, as an adapter offering them is asked them all at the open. */
export const BLEND_SAMPLED_TEXTURES_ALL =
  limitOf('maxSampledTexturesPerShaderStage') +
  BLEND_TEXTURE_FEATURES.reduce((sum, { count }) => sum + count, 0)
