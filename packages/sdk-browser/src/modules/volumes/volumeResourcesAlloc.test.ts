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
import { NO_LOD, type LodValue } from './volumeLod.ts'
import { askedVolumes } from './volumeAsked.fixture.ts'

test('the resources of a volume asked at each image allocate nothing', async () => {
  const { device, ask } = await askedVolumes()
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
  const { ask, textures } = await askedVolumes()
  const far: LodValue = { lod: 2, bias: 0 }
  const cache = ask('smoke', far)!.cache
  const made = textures()
  for (let image = 0; image < 3; image++) {
    assert.equal(ask('smoke', far)!.cache, cache, 'the grids’ ask')
    assert.equal(ask('smoke', far)!.cache, cache, 'the image’s ask')
  }
  assert.equal(textures(), made, 'no texture made')
  // Asked at another level, the cache is made again: what the grids' ask at full detail did.
  assert.notEqual(ask('smoke', NO_LOD)!.cache, cache)
  assert.equal(textures(), made + 1)
})
