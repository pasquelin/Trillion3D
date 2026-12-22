// While the automatic exposure's code is absent — its round refused at the preparation, its pause
// running — no view can measure: an automatic exposure is held as the manual method holds it
// (`heldExposureOf`), so the first image is shown at the camera's exposure, never at an exposure of
// 1, and a view at rest rests, no readback awaited. A file of its own: no test before it in its
// process loads the code, which lends its measure for the process's life.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { exposureAdapting } from '../../post/exposure/frame.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { loadAutoExposureCode } from './kit.fixture.ts'

test('the code refused at the preparation: the first image is held as the manual method holds it, and a view at rest rests', async (t) => {
  // Every load of the round refused (its one import): the preparation goes on without the row.
  const served = servedFamily('autoExposure', loadAutoExposureCode, 1)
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

test('the exposure turned automatic after images shown at one: kept while the code is on its way, then held as the manual method holds it once the code is refused', async (t) => {
  const served = servedFamily('autoExposure', loadAutoExposureCode, 1)
  const session = litSession()
  t.after(async () => {
    await session.close()
    served.restore()
  })
  const { store } = session.rt.lights
  store!.setEnvironment({ ...store!.environment, exposure: 1 } as never)
  await session.backend.prepare()
  await draw(session.backend, 2)
  const exposure = () => preExposureOf(session.rt).exposure
  assert.equal(exposure(), 1)
  store!.setEnvironment({ ...store!.environment, exposure: 'auto' } as never)
  // Not flushed: a flush waits for the code.
  for (const x of [0.1, 0.2]) session.backend.render(cameraAt(x, 5))
  assert.deepEqual([served.asked(), served.refusals()], [1, 0], 'its code on its way')
  assert.equal(exposure(), 1, 'the image as it was')
  served.open()
  await served.demand.settled()
  session.backend.render(cameraAt(0.3, 5))
  assert.equal(served.refusals(), 1)
  assert.ok(preExposureOf(session.rt).held, 'no measure can exist')
  assert.notEqual(exposure(), 1, 'the exposure the manual method holds')
})
