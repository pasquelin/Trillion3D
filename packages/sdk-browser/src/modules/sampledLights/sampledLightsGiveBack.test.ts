// What the sampled lighting gives back where no stop of its module comes: the light it left the lit
// pass's resources, which every session's lit pass reads (`heldDirectLightResources`, one record), is
// none in an image whose row is not wanted — a session that never lights with it binds no texture
// another one's code made —; and a session no world opened, its own setting turned off, wants the
// row one image more, so its passes give back the view's lighting there, as at each image before
// they moved, and want none after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { heldDirectLightResources } from '../../frame/prepare/contractLight.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { SAMPLED_LIGHTS_SLOT } from './engine.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { findRecord } from './release.ts'

/** A lit session under the sun lit by the sampled lighting through its own setting (no world
 *  opened it), the directional lights sampled too, so the lighting lights something. */
const sampledSession = () => litSession({ sampledLights: true, sampledLightsDirectional: true })

test('an image whose row is not wanted binds no light another session left', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const lighting = sampledSession()
  const walking = litSession()
  try {
    await lighting.backend.prepare()
    await draw(lighting.backend, 3)
    assert.ok(heldDirectLightResources().sampledLight, 'the light the lighting session left')
    await walking.backend.prepare()
    walking.backend.render(cameraAt(0.4, 5))
    await walking.backend.flush()
    assert.equal(SAMPLED_LIGHTS_SLOT.wanted(walking.rt), false)
    assert.equal(heldDirectLightResources().sampledLight, undefined, 'none bound by the other')
  } finally {
    walking.close()
    lighting.close()
    served.restore()
  }
})

test("a session no world opened, its setting turned off, wants the row one image more and gives its view's lighting back there", async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  const { rt, backend } = session
  const context = rt.context as unknown as Record<string, unknown>
  const surfaceOf = () => findRecord(rt.gpu, rt.gpu.device!)?.surface
  try {
    await backend.prepare()
    await draw(backend, 3)
    assert.ok(surfaceOf(), "the view's lighting held")
    context.sampledLights = false
    settingsWritten(context)
    assert.equal(SAMPLED_LIGHTS_SLOT.wanted(rt), true, 'one image more, to give it back')
    backend.render(cameraAt(0.4, 5))
    await backend.flush()
    assert.equal(surfaceOf(), undefined, "the view's lighting given back")
    assert.equal(SAMPLED_LIGHTS_SLOT.wanted(rt), false, 'none wanted after')
  } finally {
    session.close()
    served.restore()
  }
})
