// A program that sorts its layers per pixel (`sortedTranslucentPixels`) draws its layers through the pass that
// sorts them, not the far-to-near draws the layers' motion pass repeats: it holds no motion stage, of
// either kind of layer, no motion vertex stage, and no motion pipeline, the image following no layer's
// motion; the program that blends holds both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import { blendWorldLanding } from '../growth.ts'
import { blendShader } from '../shader.ts'
import { transmitWgsl } from '../transmission/transmitWgsl.ts'

/** A device that grants the sorted buffers and the collect's depth beside the blends' textures. */
const GRANTS = {
  ...BACKEND,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}

test('the module that sorts per pixel holds neither motion stage, the transmissive one included; the one that blends holds both', () => {
  const stage = (ordered: boolean) =>
    transmitWgsl({}, false, undefined, undefined, false, undefined, ordered)
  const sorted = blendShader({}, { oit: true, stage: stage(true) })
  assert.ok(!sorted.includes('fsBlendMoved'), 'no blend motion stage')
  assert.ok(!sorted.includes('fsTransmitMoved'), 'no transmissive motion stage')
  const blended = blendShader({}, { stage: stage(false) })
  assert.ok(blended.includes('fsBlendMoved'))
  assert.ok(blended.includes('fsTransmitMoved'))
})

test('the programs built for the sorted translucency have no motion pipelines; built again without it, they do', async () => {
  const { rt } = await drawnQuad({}, undefined, GRANTS)
  assert.ok(rt.vis.blendPipelines?.moved, 'blending: the motion pass')
  Object.assign(rt.context, { sortedTranslucentPixels: true })
  await blendWorldLanding(rt)
  assert.ok(rt.vis.blendPipelines?.oit, 'sorting')
  assert.equal(rt.vis.blendPipelines.moved, undefined, 'no motion pass')
  Object.assign(rt.context, { sortedTranslucentPixels: false })
  await blendWorldLanding(rt)
  assert.ok(rt.vis.blendPipelines?.moved, 'blending again')
})
