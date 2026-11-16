// A sky turned on after the session's first image over a scene's atmosphere: the air's variants its
// parts want — the haze apart the clouds read, the haze around the sky light's capture — compile off
// the frame while it is not shown, the images drawn with their air and no frame held on them; the sky
// lands once they did, and the air is asked them from then on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { airRequests } from '../../frame/render/airState.ts'
import { cloudShadowStateOf } from '../../frame/render/encodeCloudShadow.ts'
import { skyLightReady, skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { skyShown } from './shown.ts'
import { createSkyGate } from './world/engine.ts'
import { programsHeld, start, untilShown, type Session } from './skyLanding.fixture.ts'

/** The labels of the air's variants the sky wants: the haze apart, the haze around the capture. */
const VARIANTS = /air haze apart|air capture haze/

/** The images whose air was built: one compute pass of the air an image. */
const airBuilt = ({ gpu }: Session) =>
  gpu.commands.filter((command) => command === 'compute Trillion3D air').length

test("over an atmosphere, the air's variants the sky wants hold no frame while it is not shown: the images keep their air, the sky lands once they compiled", async () => {
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  const { rt } = session
  rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
  // The variants alone held: every other part of the sky lands meanwhile.
  const { hold, land } = programsHeld(session, VARIANTS)
  // Every other part ready: the capture's cube whole, the clouds' shade built.
  const othersReady = () => !!skyLightReady(skyLightStateOf(rt)) && !!cloudShadowStateOf(rt).set
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    // Clouds whose haze starts past the ground (the haze apart), in the sky light's capture (its haze around).
    start(session, gate, { skyLight: true, clouds: { hazeMieStartKm: 2 } })
    for (let image = 0; image < 200 && !othersReady(); image++) {
      const drawn = session.drawnImages(),
        air = airBuilt(session)
      session.backend.render(cameraAt(0.2 + image * 0.01, 5))
      await turn()
      assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the variants')
      assert.equal(airBuilt(session), air + 1, 'with its air')
      assert.equal(
        session.waitedFor().some((label) => VARIANTS.test(label)),
        false,
      )
    }
    assert.equal(othersReady(), true, "the sky light's cube whole and the clouds' shade built")
    // Rendered, not flushed: a page's read waits for the variants swapped in.
    for (let image = 0; image < 3; image++) {
      session.backend.render(cameraAt(0.1, 5))
      await turn()
    }
    assert.equal(skyShown(rt), false, "hidden while the air's variants compile")
    const requests = airRequests(rt)
    assert.equal(requests.separate || requests.capture360, false, 'the air not asked them yet')
    land()
    await untilShown(session)
    assert.equal(skyShown(rt), true, 'landed once they compiled')
    await draw(session.backend, 1)
    assert.equal(requests.separate && requests.capture360, true, 'the air asked them from then on')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})
