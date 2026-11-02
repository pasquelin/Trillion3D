// The scene trace's culling pass (`sceneCullPass.ts`): encoded each image under every mode, for a ray's walk reads the boxes it writes;
// nothing before its kernel lands, and every placement then stays in, its box not known.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { createCullGroups, encodeSceneCull } from './sceneCullPass.ts'

test('the words and the boxes are written each image, none before the kernel lands', async () => {
  const gpu = fakeDevice()
  const { device } = gpu
  const buffer = (usage: number) => device.createBuffer({ size: 256, usage })
  const bound = {
    params: buffer(GPUBufferUsage.UNIFORM),
    table: buffer(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
    views: { nodes: {}, frames: {}, worlds: {}, tree: {} } as unknown as DagReadTables,
  }
  const groups = createCullGroups()
  const encode = (placements = 3) =>
    encodeSceneCull(device, device.createCommandEncoder(), groups, bound, placements)
  assert.equal(encode(), false, 'the first call starts the compile, no pass until it lands')
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(encode(0), false, 'no placement, no pass')
  assert.equal(encode(5), true)
  assert.equal(encode(), true, 'each image')
  assert.equal(gpu.computePasses.length, 2)
})
