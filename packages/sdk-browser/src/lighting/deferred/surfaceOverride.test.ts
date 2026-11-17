// The rewrite of the surfaces a capture's views draw rough (`surfaceOverride.ts`), made once a
// device: a session's close lets it go (`disposeSurfaceRewrite`), its block retired with its
// program, where the block stayed for the handle's sweep at every close; a later ask makes it
// again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { disposeSurfaceRewrite, surfaceRewritePipeline } from './surfaceOverride.ts'

const BLOCK = 'Trillion3D surface rewrite block'

test("a device's surface rewrite is let go at its session's close, its block destroyed; a later ask makes it again", () => {
  const gpu = fakeDevice()
  const pipeline = surfaceRewritePipeline(gpu.device)
  assert.equal(surfaceRewritePipeline(gpu.device), pipeline, 'one for the device')
  const blocks = () => gpu.buffers.filter(({ label }) => label === BLOCK)
  assert.equal(blocks().length, 1, 'its block made with it')
  disposeSurfaceRewrite(gpu.device)
  destroyAllRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(blocks()[0]), 'its block destroyed')
  assert.notEqual(surfaceRewritePipeline(gpu.device), pipeline, 'made again at the next ask')
  assert.equal(blocks().length, 2, 'with a block of its own')
  disposeSurfaceRewrite(gpu.device)
  destroyAllRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(blocks()[1]), 'let go again')
})
