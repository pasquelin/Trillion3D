// A volume the store holds no more is let go by the view at its next image (`dropGoneVolumes`, asked
// once the store changed): its record, the frame the scene shows of it, its buffers and caches and
// its frames uploaded, each retired with the image that may still name it — a volume that stays
// keeps all of its, though its id begins with the gone one's —, where a page that added and removed
// volumes kept every one's for the view's life.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { dropGoneVolumes } from './liveShadingResources.ts'
import { askedVolumes } from './volumeAsked.fixture.ts'

test('a volume removed from the store is let go by the view, one that stays kept whole', async () => {
  const { device, destroyed, held, ask, volumeOf } = await askedVolumes()
  const gone = ask('smoke')!,
    kept = ask('smoke 2')!
  const goneTextures = [gone.cache, gone.slotsGpu[0]!.gpu.pageTable]
  const keptTextures = [kept.cache, kept.slotsGpu[0]!.gpu.pageTable]
  held.scene.frames.set('smoke', 0)
  held.scene.frames.set('smoke 2', 0)
  const image = openEncoder(device, () => device.createCommandEncoder())
  dropGoneVolumes(held, [volumeOf('smoke 2')])
  const { caches, buffers, scene } = held
  assert.deepEqual(
    [caches.has('smoke:'), buffers.has('smoke values'), buffers.has('smoke slots')],
    [false, false, false],
    'its cache and buffers let go',
  )
  assert.deepEqual([scene.uploads.has('smoke:0'), scene.frames.has('smoke')], [false, false])
  assert.deepEqual(
    [caches.has('smoke 2:'), buffers.has('smoke 2 values'), scene.uploads.has('smoke 2:0')],
    [true, true, true],
    'the volume that stays kept',
  )
  assert.equal(scene.frames.has('smoke 2'), true)
  destroyRetired(device, image)
  const gave = (texture: object) => destroyed.includes(texture as never)
  assert.deepEqual(
    goneTextures.map(gave),
    [true, true],
    'retired, destroyed once the image settled',
  )
  assert.deepEqual(keptTextures.map(gave), [false, false])
  assert.notEqual(ask('smoke'), gone, 'added again, its record is made anew')
})
