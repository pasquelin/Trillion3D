// What the fog volume's passes choose at each image allocates nothing: the scatter it runs is
// written into one record (`scatterOf`), the voxelisation of the objects' graphs into the volume's
// own (`graphPass`), and the program of a set of graphs is found by a plain loop, the set before it
// changing place with the one in place (`graphVoxelize`) — where each image made a record for each,
// a closure for the lookup, and a list for the move. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made
// an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { resolveFogVolume } from '../../../../sdk-core/src/scene/volume/contracts.ts'
import { createFogGroups, scatterOf, type FogPassContext, type FogPassInputs } from './passes.ts'
import { graphPass, newGraphPass } from './graphPass.ts'
import { createFogVolumeResources } from './resources.ts'
import { voxelGraphSet } from './voxelGraph.ts'
import type { VoxelBuffers } from './voxelGpu.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'

test('the scatter an image runs is chosen allocating nothing, whichever it is', () => {
  const program = (name: string) => ({ name, pipeline: { ready: true } })
  const sampled = [program('sampled'), program('sampled sky')]
  const sky = program('sky')
  const groups = createFogGroups()
  const context = {
    resources: {
      sampledScatter: (withSky: boolean) => sampled[withSky ? 1 : 0],
      skyScatter: () => sky,
      programs: { scatter: program('plain') },
    },
    groups,
  } as unknown as FogPassContext
  const volume = { drawn: 1, image: 1 }
  const field = {}
  // The four scatters: sampled with and without the field, the sky's, the plain one.
  const inputs = [
    { mlVolume: volume, field },
    { mlVolume: volume },
    { field },
    {},
  ] as unknown as FogPassInputs[]
  // The stand-in programs carry their names, which a fog program has none of.
  const names = inputs.map(
    (input) => (scatterOf(context, input).program as unknown as { name: string }).name,
  )
  assert.deepEqual(names, ['sampled sky', 'sampled', 'sky', 'plain'])
  assert.equal(scatterOf(context, inputs[0]!), scatterOf(context, inputs[3]!), 'one record')
  const bytes = grown((i) => void scatterOf(context, inputs[i & 3]!))
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

test('the voxelisation of the graphs of two sets taking turns is found allocating nothing', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const resources = createFogVolumeResources(device, () => {}, NO_GATE)
  const setOf = (n: number) => {
    const g = material.graph('volume')
    g.output('baseColor', g.constant(n, 0, 0))
    return voxelGraphSet([resolveFogVolume({ id: `g${n}`, graph: g })])!
  }
  const sets = [setOf(1), setOf(2)]
  const values = {} as GPUBuffer
  const voxel = { graphs: sets[0], graphValues: values }
  const into = newGraphPass(createFogGroups())
  const first = graphPass(voxel as unknown as VoxelBuffers, resources, into)
  assert.equal(first, into, 'written into the volume’s record')
  assert.equal(first?.values, values)
  const one = first?.program
  voxel.graphs = sets[1]
  const second = graphPass(voxel as unknown as VoxelBuffers, resources, into)?.program
  let other = 0
  const bytes = grown((i) => {
    voxel.graphs = sets[i & 1]
    const made = graphPass(voxel as unknown as VoxelBuffers, resources, into)
    if (made?.program !== (i & 1 ? second : one)) other++
  })
  assert.equal(other, 0, 'each set’s program found again, none compiled')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  resources.dispose()
})
