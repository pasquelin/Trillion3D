// While the automatic exposure's code is absent — its round refused at the preparation, its pause
// running — no view can measure: an automatic exposure is held as the manual method holds it
// (`heldExposureOf`), so the first image is shown at the camera's exposure, never at an exposure of
// 1, and a view at rest rests, no readback awaited. A file of its own: no test before it in its
// process loads the code, which lends its measure for the process's life.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { exposureAdapting } from '../../post/exposure/frame.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { loadAutoExposureCode } from './kit.fixture.ts'

test('the code refused at the preparation: the first image is held as the manual method holds it, and a view at rest rests', async (t) => {
  // Every load of the round refused (`HTTP_ATTEMPTS`): the preparation goes on without the row.
  const served = servedFamily('autoExposure', loadAutoExposureCode, 2)
  served.open()
  const session = litSession()
  t.after(async () => {
    await session.close()
    served.restore()
  })
  await session.backend.prepare()
  await draw(session.backend, 1)
  assert.deepEqual([served.demand.arrived, served.refusals()], [false, 1], 'its round refused')
  const pre = preExposureOf(session.rt)
  assert.ok(pre.held, 'the exposure held')
  assert.equal(pre.exposure, pre.held.exposure, 'the image shown at the held exposure')
  assert.notEqual(pre.exposure, 1, 'never at an exposure of 1')
  assert.equal(exposureAdapting(session.rt), false, 'nothing to adapt toward: a view at rest rests')
})
