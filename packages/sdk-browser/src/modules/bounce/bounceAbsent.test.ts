// An image the bounce is asked in while its code is absent — refused, as a code not yet arrived
// is — rigs no probe and casts none, and the pre-light step tells the lighting the probes left it
// nothing (`leaveToSkyLight`), as their own pass does where they cast none: the image of
// `bounce: false`, the pixels reading the sky light's irradiance.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'

test('an image of the bounce asked while its code is absent tells the lighting the sky light, and casts no probe', async (t) => {
  // Every load of the family refused: the code never arrives.
  const served = servedFamily('bounce', async () => ({ passSlot: {} }), 1_000)
  t.after(served.restore)
  served.open()
  const session = litSession({ bounce: true })
  t.after(session.close)
  const failures: string[] = []
  const fail = session.rt.diag.diagnosticFailure
  session.rt.diag.diagnosticFailure = (code, error) => {
    failures.push(code)
    fail(code, error)
  }
  // Its round refused at the preparation, which goes on without the row.
  await session.backend.prepare()
  await draw(session.backend, 1)
  const { rt } = session
  assert.ok(served.asked() > 0, 'the bounce was asked: its code was fetched')
  assert.equal(rt.bounce.wanted, false, "the module off's image while its code is absent")
  const deferred = rt.gpu.deferred
  assert.ok(deferred, 'the image is lit')
  const told: number[] = []
  const set = deferred.setScreenProbes
  deferred.setScreenProbes = (foliage, albedo, intensity, mode) => {
    told.push(mode)
    set(foliage, albedo, intensity, mode)
  }
  const drawn = session.drawnImages()
  // A count an image before left in the store, which no image of the code absent may keep as its own.
  rt.bounce.screen!.metrics = { probes: 64 } as never
  await draw(session.backend, 1)
  assert.equal(session.drawnImages(), drawn + 1, 'the image is drawn, never held for the code')
  assert.equal(told.length, 1, 'the lighting is told once an image')
  assert.ok(told[0] === 0 || told[0] === 1, `the sky light's words: mode ${told[0]}`)
  assert.equal(rt.bounce.probes, undefined, 'no probe rigged')
  assert.equal(rt.gpu.screenProbes, undefined, 'no screen probe cast')
  assert.equal(rt.bounce.screen?.metrics, undefined, 'no count of probes kept')
  assert.match(rt.bounce.reason ?? '', /code could not be loaded/, 'the refusal is the reason')
  assert.equal(failures.filter((code) => code === 'bounce-unavailable').length, 1, 'told once')
})

test("a code refused at the preparation: the programs of the module off's image are waited for there, the first image drawn on them", async (t) => {
  const served = servedFamily('bounce', async () => ({ passSlot: {} }), 1_000)
  t.after(served.restore)
  served.open()
  const session = litSession({ bounce: true })
  t.after(session.close)
  await session.backend.prepare()
  assert.equal(session.rt.bounce.waking, true, 'the session wakes for its code')
  assert.equal(
    pipelinesCompiling(session.rt.gpu.device),
    false,
    'the preparation waited for them all',
  )
  session.backend.render(cameraAt(0, 5))
  assert.equal(session.backend.metrics().imagesHeldEmpty, 0, 'the first image is drawn, never held')
  await session.backend.flush()
})
