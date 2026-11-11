// Each surface's kernels are compiled for its layer: what reads the surface's block of pixels (`reflectionBlock`) would
// otherwise read the opaque surface's, and a front layer of another block would trace tiles that are not its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createTraceStages } from './traceEncode.ts'
import type { TraceLayouts } from './traceGroups.ts'

test('every kernel of a surface is compiled for its layer: the opaque one and the front one', async () => {
  const { device, computePipelines } = fakeDevice()
  const layouts = new Proxy({}, { get: () => ({}) }) as TraceLayouts
  const module = {} as GPUShaderModule
  const stages = await createTraceStages(
    device,
    { trace: module },
    {} as GPUBindGroupLayout,
    layouts,
  )
  const layers = new Map<string, unknown[]>()
  for (const { compute } of computePipelines) {
    const asked = layers.get(compute.entryPoint!) ?? []
    layers.set(compute.entryPoint!, [...asked, compute.constants?.REFLECTION_LAYER])
  }
  assert.deepEqual(layers.get('keepDepth'), [undefined])
  layers.delete('keepDepth')
  for (const [entry, asked] of layers) {
    const own = entry.endsWith('Opaque') ? [0] : entry.endsWith('Front') ? [1] : [0, 1]
    assert.deepEqual(asked.toSorted(), own, entry)
  }
  assert.notEqual(stages.opaque.classify, stages.front.classify)
})
