// The resources of a heterogeneous volume asked at each image allocate nothing once its program,
// its frame and its cache stand (`volumeResourcesOf`): the answer, the slots of the sparse volumes
// it reads and the words of their uniform are its record's, written in place; the scene nodes and
// the textures of its graph are read into lists the record holds; its graph is compiled, its
// program and its upload found again, its resolutions written and its cache found by its role,
// with no key text, list, closure nor iterator made — where each ask made the answer, the slots'
// list and records, the graph's nodes twice over, the resolutions and their texts, the cache's key,
// the program's and the upload's keys, a frame's key, the slots' words and their packed uniforms,
// and a closure for the graph's compile and its values. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object
// made an image weighs sixteen bytes at least. The queue's writes are the kit's to record: the
// measure is of the volume's own work.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SparseVolumeEntry, SparseVolumeFrame } from './file/sparseVolumeFile.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import type { State } from './liveShadingState.ts'
import { volumeResourcesOf } from './liveShadingResources.ts'
import { NO_LOD, type LodValue } from './volumeLod.ts'

/** A frame of one level and no tile: its page table of one page, no attribute texture. */
const frame = {
  mipCount: 1,
  pageCount: 0,
  tileCount: 0,
  resolution: [32, 32, 32],
  min: [0, 0, 0],
  max: [32, 32, 32],
  pageTableResolution: [1, 1, 1],
  pageTableMin: [0, 0, 0],
  pageTableMax: [1, 1, 1],
  formats: [0, 0],
  fallback: [new Float32Array(4), new Float32Array(4)],
  mipPages: new Uint32Array(2),
  coords: new Uint32Array(0),
  tileIndices: new Uint32Array(0),
  parents: new Uint32Array(0),
  tileOffsets: new Uint32Array(0),
  voxelsA: new Uint16Array(0),
  data: new Uint8Array(0),
} as unknown as SparseVolumeFrame

/** A volume of a graph that reads its sparse volume, asked by a view of the kit's device once its
 *  kernels landed (`volumeResourcesOf`), at `lod`; the textures the device made. */
async function askedVolume() {
  // Room for the graph's sparse volume beside the march's own textures (`sparseAllowed`).
  const { device } = fakeDevice({ limits: { maxSampledTexturesPerShaderStage: 32 } })
  let textures = 0
  const createTexture = device.createTexture.bind(device)
  device.createTexture = (descriptor) => (textures++, createTexture(descriptor))
  const g = material.graph('volume')
  const sampled = g.channel(g.sparseVolumeTextureSample(0), 'rgb')
  g.output('emissive', g.multiply(sampled, g.scalarParameter('density', 2)))
  const volume = {
    id: 'smoke',
    source: 0,
    graph: g,
    lightingDownsampleFactor: 2,
  } as unknown as ResolvedHeterogeneousVolume
  const entry = {
    node: 0,
    uri: 'smoke',
    resolution: [32, 32, 32],
    mipLevels: 1,
    frames: [{ offset: 0, bytes: 0, matrix: [] }],
  } as unknown as SparseVolumeEntry
  const sparse: SparseVolumes = {
    volumes: [entry],
    volumeOfNode: (node) => (node === 0 ? entry : undefined),
    frame: () => frame,
  }
  const held = {
    device,
    scene: { programs: new WeakMap(), uploads: new Map(), closed: false },
    caches: new Map(),
    buffers: new Map(),
    steps: new Map(),
  } as unknown as State
  const rt = {
    diag: { diagnosticFailure() {} },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  const settings = () => 0
  const c = { held, rt, device, sparse, settings, beerFormat: 'rgba16float' as const }
  const placed = { volume, entry, index: 0 }
  const ask = (lod: LodValue = NO_LOD) => volumeResourcesOf(c, placed, lod, false, 'plain')
  assert.equal(ask(), undefined, 'none while its kernels compile')
  for (let turn = 0; turn < 5; turn++) await new Promise((land) => setImmediate(land))
  return { device, ask, textures: () => textures }
}

test('the resources of a volume asked at each image allocate nothing', async () => {
  const { device, ask } = await askedVolume()
  const first = ask()
  assert.ok(first, 'its kernels landed')
  const cache = first.cache,
    upload = first.slotsGpu[0]?.gpu
  assert.ok(upload, 'its sparse volume uploaded')
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(() => {
    const again = ask()
    if (again !== first || again.cache !== cache || again.slotsGpu[0]?.gpu !== upload) other++
  })
  assert.equal(other, 0, 'the same record, cache and upload at every image')
  assert.deepEqual(first.resolution, [32, 32, 32])
  assert.deepEqual(first.cacheSize, [16, 16, 16], 'the cache at half the voxels a side')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

// The voxel grids and the image ask a volume's resources twice an image (`gridSourcesOf`, then
// `encodeVolume`): its lighting cache is held at the level asked, so both ask at the volume's one
// level of the image (`Placement.lod`) — a far volume asked at its full detail by the grids made its
// cache again at each of the two asks.
test("a volume's two asks of an image at its one level of detail hold one cache: no texture made", async () => {
  const { ask, textures } = await askedVolume()
  const far: LodValue = { lod: 2, bias: 0 }
  const cache = ask(far)!.cache
  const made = textures()
  for (let image = 0; image < 3; image++) {
    assert.equal(ask(far)!.cache, cache, 'the grids’ ask')
    assert.equal(ask(far)!.cache, cache, 'the image’s ask')
  }
  assert.equal(textures(), made, 'no texture made')
  // Asked at another level, the cache is made again: what the grids' ask at full detail did.
  assert.notEqual(ask(NO_LOD)!.cache, cache)
  assert.equal(textures(), made + 1)
})
