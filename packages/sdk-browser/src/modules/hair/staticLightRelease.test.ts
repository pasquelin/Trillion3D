// The strands' static light (`encodeHairStaticLight`) binds the baked light volume in a group its
// environment keeps (`staticLightBinds`); an image that binds none — the baked light stopped, its
// lightmap let go — forgets the group and what it named, where the identity kept the freed lightmap
// reached while the view's environment lived.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { encodeHairStaticLight, staticLightBinds } from './environment.ts'
import type { HairViewGpu } from './viewGpu.ts'

test('an image with no lightmap lets go the one the static light bound last', async () => {
  installGpuGlobals()
  const device = {
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => ({ entries: descriptor.entries }),
  } as unknown as GPUDevice
  const pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPUComputePipeline
  const binds = staticLightBinds()
  // Bound in its own scope: once bound, nothing here holds the lightmap.
  const bound = (() => {
    const lightmap: { entries(first: number): GPUBindGroupEntry[] } = { entries: () => [] }
    binds.lightmap(device, pipeline, lightmap, undefined, undefined)
    return new WeakRef(lightmap)
  })()
  const view = {
    environment: { staticBinds: binds, ran: false, mode: 'sh' },
  } as unknown as HairViewGpu
  // A session whose baked light reads no lightmap: no data, no file.
  const rt = { run: { frame: 1 }, context: {}, gpu: {} } as unknown as WebgpuPagesRuntime
  encodeHairStaticLight(rt, device, {} as GPUCommandEncoder, view)
  assert.ok(
    await collectUntil(() => bound.deref() === undefined),
    'the lightmap let go while the environment lives',
  )
  assert.equal(view.environment!.staticBinds, binds, 'the environment still held')
})
