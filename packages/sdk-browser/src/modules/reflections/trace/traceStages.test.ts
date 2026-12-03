// Each surface's kernels are compiled for its layer: what reads the surface's block of pixels (`reflectionBlock`) would
// otherwise read the opaque surface's, and a front layer of another block would trace tiles that are not its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  REFLECTION_CLEAR_PASS,
  REFLECTION_OWN_RAYS_PASS,
  REFLECTION_RESOLVE_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { createTraceStages, PASSES } from './traceEncode.ts'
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

// Mutant: the own rays dispatched in the resolve's pass again — a measure of them read as the resolve's.
test('the own rays of the outlines run in a pass of their own, timed under their label, between the clear and the resolve', () => {
  const labels: string[] = PASSES.map(({ label }) => label)
  const own = labels.indexOf(REFLECTION_OWN_RAYS_PASS)
  assert.deepEqual(
    [labels.indexOf(REFLECTION_CLEAR_PASS), labels.indexOf(REFLECTION_RESOLVE_PASS)],
    [own - 1, own + 1],
  )
})
