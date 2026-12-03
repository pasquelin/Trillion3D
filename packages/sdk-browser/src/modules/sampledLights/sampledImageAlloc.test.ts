// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { sampledView } from './sampledView.fixture.ts'

// An image of the sampled lighting — the surfaces' tiles, the draw of their lights, the maps', the
// screen's and the distance field's traces, the hash, the shading and the filters, in one phase or
// split around the shadow maps — is encoded allocating nothing once the view's groups stand: its
// geometry, its uniform's words and image, its passes' context, each group's names and the records
// the next passes read are the view's, written over in place; the sampling's family is found by
// number. Where each image made the geometry and its key's text, the family's label from a copy of
// the key, the lists of stages it waited for, the uniform's buffer and its views, the context, a
// list of names and a closure a group, the compaction's groups and the record of its samples:
// some 170 objects a layer. Measured as the optimiser compiles it, escape analysis off.

// Fails where an image makes its geometry, its context, a list of names or a closure a group, the
// uniform's buffer or the record of its samples again.
test('an image of the sampled lighting is encoded allocating nothing once its groups stand', async () => {
  const { device, kit, image, groups, failed } = sampledView()
  // The first images ask the programs, the sampling's family's among them.
  for (let i = 2; i < 6 && !image(i); i++) await pipelinesSettled(device)
  assert.deepEqual(failed, [], 'every program compiled')
  assert.equal(image(10), true, 'both views encoded, their resources and groups made')
  const made = groups()
  // The queue's writes are the device's to record: the measure is of the image's own work.
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(
    (i) => {
      if (!image(11 + i)) other++
    },
    [kit.encode],
  )
  assert.equal(other, 0, 'both views encoded at every image')
  assert.equal(groups(), made, 'no group made again')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
