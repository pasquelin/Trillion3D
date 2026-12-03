// The temporal pass binds the layers' motion target wherever the frame's targets hold it
// (`layerMotionTarget`), drawn this image or not — the uniform says when it is followed —, so the
// analysis's groups that name it stay as they were from a moving image to a still one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime } from './frame.fixture.ts'
import type { LayerMotionTarget } from '../../blend/layerMotionHeld.ts'

test('the layers motion target is bound on a still image as on the moving one before it, the uniform saying none is followed', () => {
  const { rt, temporal, frame } = runtime()
  const target = { motion: true } as unknown as GPUTextureView
  Object.assign(rt, { blendState: { blendGpu: [{}] } })
  rt.gpu.layerMotion = { texture: {}, view: target, drawnAt: -1 } as unknown as LayerMotionTarget
  frame(false)
  assert.equal(temporal.inputs.layerMotion, target, 'bound')
  frame(true)
  assert.equal(temporal.inputs.layerMotion, target, 'still bound: the groups stay')
})
