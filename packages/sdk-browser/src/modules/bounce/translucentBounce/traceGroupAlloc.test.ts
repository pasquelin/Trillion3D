// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import type { TranslucentBounceState } from './gpu.ts'
import type { TranslucentBounceKernels } from './kernels.ts'
import { traceGroupOf, type GiTraceInputs } from './traceGroup.ts'

// The translucency trace's group is found again at each image with nothing allocated while what it
// names stands: what it names is written over its identity's list in place, where the list was
// emptied by `length = 0`, which gave its store back, and the next write made one at each image.

test('the translucency trace’s group is found again allocating nothing while what it names stands', () => {
  let made = 0
  const device = { createBindGroup: () => ({ made: ++made }) } as unknown as GPUDevice
  const named = (name: string) => ({ name })
  const state = {
    trace: createWebgpuBindIdentity(),
    resources: { frame: named('frame'), cones: [named('cones')] },
  } as unknown as TranslucentBounceState
  const kernels = { trace: { layout: named('layout') } } as unknown as TranslucentBounceKernels
  const inputs = {
    params: named('params'),
    bounceGrid: named('bounceGrid'),
    probes: named('probes'),
    lights: named('lights'),
    blue: named('blue'),
    cacheFinal: named('cacheFinal'),
    cacheRaw: named('cacheRaw'),
    cacheSky: named('cacheSky'),
    reads: {
      field: { readEntries: () => [], readGeneration: 0 },
      hit: {
        tables: named('tables'),
        depth: named('depth'),
        final: named('final'),
        feedback: named('feedback'),
        grid: named('grid'),
        instances: named('instances'),
      },
    },
  } as unknown as GiTraceInputs
  const group = traceGroupOf(device, state, kernels, inputs)
  assert.equal(made, 1, 'made at the first image')
  assert.equal(traceGroupOf(device, state, kernels, inputs), group, 'found again')
  let other = 0
  const bytes = grown(() => {
    if (traceGroupOf(device, state, kernels, inputs) !== group) other++
  }, [traceGroupOf])
  assert.equal(other, 0, 'the same group at every image')
  assert.equal(made, 1, 'never made again')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
