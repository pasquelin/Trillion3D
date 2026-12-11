// The voxelisation of the fog's objects written at each image allocates nothing once its buffers
// stand (`createVoxelBuffers`'s `write`): the store's objects are read from its one list by index
// (`createNamedStore`'s `values`), and the textures an object's graph reads are warmed in the atlas
// from a list the values hold (`GraphValues.add`, `slots.current`) — where each image made an
// iterator over the store's map two or three times, and a graph's every texture list and set
// (`readTextures`) for each object that wears one. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made an
// image weighs sixteen bytes at least. The queue's writes are the kit's to record: the measure is of
// the voxelisation's own work.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { createSceneFogVolumeStore } from '../../../../sdk-core/src/scene/volume/store.ts'
import { createVoxelBuffers, type VoxelGraphMaps } from './voxelGpu.ts'
import type { FogAtlas } from './voxelGraph.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

test('the voxelisation of objects whose graph reads a texture writes each image allocating nothing', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  // A graph of the volume domain that reads a texture, worn by two objects.
  const g = material.graph('volume')
  const albedo = g.vectorParameter('albedo', [0.5, 0.25, 1, 1])
  const noise = g.textureSample(new Texture(), { uv: g.componentMask(g.worldPosition(), 'rg') })
  g.output('baseColor', g.channel(albedo, 'rgb'))
  g.output('subsurfaceColor', g.multiply(g.channel(noise, 'r'), g.constant(2, 2, 2)))
  const store = createSceneFogVolumeStore()
  store.add({ id: 'smoke', graph: g })
  store.add({ id: 'mist', graph: g })
  const identity = Array.from(IDENTITY_MATRIX4)
  const camera = { depthViewProj: identity, world: identity, eye: [0, 0, 0] }
  const settings = {
    volumetricFogVoxelizationSlicesPerPass: 8,
    volumetricFogVoxelizationShowOnlyPass: -1,
  }
  const medium = { farEnd: 1000 }
  const clocks = { time: 0, realTime: 0 }
  // The atlas: the texture at its slot, the textures each object's graph reads counted as warmed.
  let warmed = 0
  const atlas = {} as FogAtlas
  const maps: VoxelGraphMaps = {
    slotOf: () => 3,
    warm: (textures) => void (warmed += textures.length),
    atlas: () => atlas,
  }
  const buffers = createVoxelBuffers(device)
  const write = () => buffers.write(store, camera, settings as never, medium as never, maps, clocks)
  assert.equal(write(), 2, 'both objects reach the volume')
  assert.ok(buffers.graphs?.textured, 'their graph read through the atlas')
  assert.equal(warmed, 2, 'the texture each graph reads warmed')
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(() => {
    if (write() !== 2) other++
  })
  assert.equal(other, 0, 'both written at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
