// A sky turned on after the session's first image whose sky light reads the clouds' sky occlusion:
// the occlusion's filter compiles with the clouds' shadow maps' run, off the frame — no frame held on
// it — and the sky lands once it did, as it waits for the maps' own programs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { skyLightReady, skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { skyShown } from './shown.ts'
import { createSkyGate } from './world/engine.ts'
import { programsHeld, start, untilShown } from './skyLanding.fixture.ts'

const FILTER = /cloud sky occlusion filter/

test("the clouds' sky occlusion filter holds no frame and holds the sky hidden until it compiled", async () => {
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  const { rt } = session
  // The filter alone held: every other part of the sky lands meanwhile.
  const { hold, land } = programsHeld(session, FILTER)
  /** One image rendered, asserted drawn, not shown and not held on the filter. */
  const image = async (at: number) => {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(at, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the filter')
    assert.equal(
      session.waitedFor().some((label) => FILTER.test(label)),
      false,
    )
    assert.equal(skyShown(rt), false, 'hidden while the filter compiles')
  }
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate, { skyLight: { cloudAmbientOcclusion: true }, clouds: true })
    for (let at = 0; at < 200 && !skyLightReady(skyLightStateOf(rt)); at++)
      await image(0.2 + at * 0.01)
    assert.ok(skyLightReady(skyLightStateOf(rt)), "the sky light's cube whole meanwhile")
    for (let at = 0; at < 3; at++) await image(0.1)
    land()
    await untilShown(session)
    assert.equal(skyShown(rt), true, 'landed once the filter compiled')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})
