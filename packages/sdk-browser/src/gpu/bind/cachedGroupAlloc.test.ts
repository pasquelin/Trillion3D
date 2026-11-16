// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCachedGroup } from './cachedGroup.ts'

// A cached group asked over the resources it holds is found again allocating nothing: what it names
// is written over its identity's list in place, where the list was emptied by `length = 0`, which
// gave its store back, and the next write made one at each call.

test('a cached group asked over what it holds is found again allocating nothing', () => {
  let made = 0
  const device = { createBindGroup: () => ({ made: ++made }) } as unknown as GPUDevice
  const layout = {} as GPUBindGroupLayout
  const resources = Array.from({ length: 24 }, (_, at) => ({ at }))
  const entries = () => []
  const cached = createCachedGroup()
  const group = cached(device, layout, resources, entries)
  let other = 0
  const bytes = grown(() => {
    if (cached(device, layout, resources, entries) !== group) other++
  }, [cached])
  assert.equal(other, 0, 'the same group at every call')
  assert.equal(made, 1, 'made once')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} calls`)
})
