// A view asked at each image for the shape it holds is found with nothing allocated (`shapeView`):
// the holder keeps it and the reason, a kind's maker is one record made once, and the shapes are
// compared by their numbers — where each ask made the options, two closures and the answer, and
// keyed the shapes by text —, and no context is made for the closure that makes a view, which read
// the call's arguments: 64 bytes a view and an image. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made
// an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { shapeView } from './shapeView.ts'
import { ensureDfaoView, type DfaoShape } from '../../lighting/distanceField/ao/view.ts'
import { ensureCapsuleView, type CapsuleShape } from '../../lighting/shadows/capsuleShadows/view.ts'
import { ensureDfshView } from '../../lighting/distanceField/shadow/view.ts'
import { createDfshState } from '../../lighting/distanceField/shadow/frame.ts'

test('a view asked again for the shape it holds is found, nothing allocated; a shape that moved makes another', () => {
  const { device } = fakeDevice()
  const dfao: DfaoShape = { extent: [64, 48], objects: 256, perTile: 4 }
  const capsule: CapsuleShape = {
    extent: [64, 48],
    downsample: 2,
    shapes: 64,
    records: 64,
    casters: 64,
    bent: [32, 24],
  }
  const dfsh = { objects: 256, tiles: 64, perTile: 8 }
  const held = { dfao: {}, capsule: {}, dfsh: createDfshState() }
  const views = [
    ensureDfaoView(held.dfao, device, dfao),
    ensureCapsuleView(held.capsule, device, capsule),
    ensureDfshView(held.dfsh, device, dfsh),
  ]
  assert.ok(views.every(Boolean), 'each view made')
  let other = 0
  const bytes = grown(() => {
    if (ensureDfaoView(held.dfao, device, dfao) !== views[0]) other++
    if (ensureCapsuleView(held.capsule, device, capsule) !== views[1]) other++
    if (ensureDfshView(held.dfsh, device, dfsh) !== views[2]) other++
  }, [shapeView, ensureDfaoView, ensureCapsuleView, ensureDfshView])
  assert.equal(other, 0, 'the same views at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  // The caller writes its shape again: one that moved is another view.
  dfao.objects = 512
  capsule.bent = [64, 48]
  assert.notEqual(ensureDfaoView(held.dfao, device, dfao), views[0])
  assert.notEqual(ensureCapsuleView(held.capsule, device, capsule), views[1])
})
