// The modules a dissect's listing play says a pass runs are those it set in the measured segment
// alone: a module the pass set most on the way in (the warm-up, the loading, the segments a dissect
// plays before its own) is not the one the segment runs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Proto } from '../page/hook.ts'
import { countDissect, dissectModules, installDissect } from './dissectHooks.ts'
import { hashOf } from './shaderCuts.ts'

test('a pass setting a pipeline is counted in the measured segment alone', () => {
  const g = {
    GPUDevice: {
      prototype: {
        createShaderModule: (d: GPUShaderModuleDescriptor) => ({ code: d.code }),
        createComputePipeline: () => ({}),
      } as unknown as Proto,
    },
    GPUComputePassEncoder: { prototype: { setPipeline() {} } as unknown as Proto },
    GPURenderPassEncoder: { prototype: { setPipeline() {} } as unknown as Proto },
  }
  installDissect(g, { pass: 'probes', hash: '', cut: null }, () => 'probes')
  const device = g.GPUDevice.prototype as unknown as GPUDevice
  const pipelineOf = (code: string) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }) },
    })
  const approach = '// @cut early\nfn approach() {}'
  const measured = '// @cut late\nfn measured() {}'
  const pass = Object.create(g.GPUComputePassEncoder.prototype) as GPUComputePassEncoder
  // The way in sets the approach's module three times; the segment sets its own twice.
  for (let k = 0; k < 3; k++) pass.setPipeline(pipelineOf(approach))
  countDissect(true)
  for (let k = 0; k < 2; k++) pass.setPipeline(pipelineOf(measured))
  countDissect(false)
  pass.setPipeline(pipelineOf(approach))
  assert.deepEqual(
    dissectModules('probes'),
    { probes: [{ hash: hashOf(measured), cuts: ['late'], count: 2 }] },
    "the segment's module alone, never the one the way in set most",
  )
})
