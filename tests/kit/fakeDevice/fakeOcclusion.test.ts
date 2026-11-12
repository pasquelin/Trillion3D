// The kit's render pass takes occlusion queries as WebGPU allows them (`fakeOcclusion.ts`): recorded
// on a pass begun with an occlusion query set, one open at a time, each query once a pass, all ended
// before the pass ends; every other use thrown.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from './fakeDevice.ts'
import { commandArgs } from './fakeRenderPass.ts'

/** A render pass of a fresh device, begun with an occlusion set of two queries unless `bare`. */
function passOf(bare = false) {
  const gpu = fakeDevice()
  const occlusionQuerySet = gpu.device.createQuerySet({ type: 'occlusion', count: 2 })
  const pass = gpu.device
    .createCommandEncoder()
    .beginRenderPass({ colorAttachments: [], ...(!bare && { occlusionQuerySet }) })
  return { gpu, pass }
}

test('a pass begun with an occlusion set records each query begun and ended, then ends', () => {
  const { gpu, pass } = passOf()
  pass.beginOcclusionQuery(0)
  pass.endOcclusionQuery()
  pass.beginOcclusionQuery(1)
  pass.endOcclusionQuery()
  pass.end()
  const { commands } = gpu.passes[0]
  assert.deepEqual(commandArgs(commands, 'beginOcclusionQuery'), [[0], [1]])
  assert.equal(commandArgs(commands, 'endOcclusionQuery').length, 2)
})

test('an occlusion query is refused on a pass with no set, past the set, open twice or used twice', () => {
  assert.throws(() => passOf(true).pass.beginOcclusionQuery(0), /no occlusionQuerySet/)
  assert.throws(() => passOf().pass.beginOcclusionQuery(2), /past the set's 2/)
  const open = passOf().pass
  open.beginOcclusionQuery(0)
  assert.throws(() => open.beginOcclusionQuery(1), /query 0 is still open/)
  const again = passOf().pass
  again.beginOcclusionQuery(1)
  again.endOcclusionQuery()
  assert.throws(() => again.beginOcclusionQuery(1), /query 1 already used/)
})

test('a query ended with none open, or a pass ended with one open, is refused', () => {
  assert.throws(() => passOf().pass.endOcclusionQuery(), /no query is open/)
  const open = passOf().pass
  open.beginOcclusionQuery(0)
  assert.throws(() => open.end(), /occlusion query 0 is still open/)
})
