// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pagedShadowConsumerResources } from './pagedShadowConsumers.ts'

// The maps a frame projects are handed to their readers — the lit passes, the air, the volumes, each
// image — in the one record written in place, the projection's view and noise read where they are
// written: where each call made a record of the two. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
test('the maps a frame projects are handed allocating nothing', () => {
  const buffer = () => ({}) as GPUBuffer
  const projection = { uniform: buffer(), blueNoiseView: {} as GPUTextureView }
  const res = {
    current: { pageTable: buffer(), projectionData: buffer(), uniforms: buffer() },
    pagePool: [buffer()],
    edgeBounds: buffer(),
    projection,
  }
  const rt = {
    lights: { pagedShadow: { plan: { projectionCount: 1 }, res } },
  } as unknown as WebgpuPagesRuntime
  const handed = pagedShadowConsumerResources(rt)
  assert.ok(handed, 'the maps handed')
  assert.equal(handed.view, projection.uniform)
  assert.equal(handed.noise, projection.blueNoiseView)
  assert.equal(handed.pool, res.pagePool[0])
  let other = 0
  const bytes = grown(() => {
    if (pagedShadowConsumerResources(rt) !== handed) other++
  }, [pagedShadowConsumerResources])
  assert.equal(other, 0, 'the one record at every call')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} calls`)
})
