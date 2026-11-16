// What the sampled lighting gives back where no stop of its module comes: the light it left the lit
// pass's resources, which every session's lit pass reads (`heldDirectLightResources`, one record), is
// none in an image whose row is not wanted — a session that never lights with it binds no texture
// another one's code made —; and a session no world opened, its own setting turned off, has its
// arrived code's passes give back the view's lighting at its next image, as at each image before
// they moved; and a stop leaves the debug views no samples of the textures it gave back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  directLightResources,
  heldDirectLightResources,
} from '../../frame/prepare/contractLight.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { SAMPLED_LIGHTS_SLOT } from './engine.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { findRecord } from './release.ts'
import { forgetSampledInputs } from './frame.ts'
import { forgetVolumeFrame } from './volumeFrame.ts'
import { forgetSampledHair } from './hairFrame.ts'
import { sampledOfFrame } from './debug/state.ts'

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
    assert.ok(
      directLightResources(lighting.rt).sampledLight,
      'a resolve of its lit resources fills the light its code left the view',
    )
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

test("a session no world opened, its setting turned off, gives its view's lighting back at its next image", async () => {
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
    backend.render(cameraAt(0.4, 5))
    await backend.flush()
    assert.equal(surfaceOf(), undefined, "the view's lighting given back")
    assert.equal(directLightResources(rt).sampledLight, undefined, 'and no light of it filled')
  } finally {
    session.close()
    served.restore()
  }
})

test('a stop leaves the debug views no samples of the textures it gave back', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  // A numbered debug view drawn over the image, which reads the samples the image was lit with.
  const session = litSession({
    sampledLights: true,
    sampledLightsDirectional: true,
    sampledLightsVisualize: 4,
  })
  const { rt, backend } = session
  /** Whether the samples of one of the last images are kept for the debug views. */
  const kept = () => [0, 1, 2].some((back) => !!sampledOfFrame(rt, rt.run.frame - back))
  try {
    await backend.prepare()
    await draw(backend, 3)
    assert.ok(kept(), 'the samples kept for the debug views')
    assert.equal(backend.releasePassSlot('sampledLights'), true)
    assert.equal(kept(), false, 'none after the stop')
  } finally {
    session.close()
    served.restore()
  }
})

// Fails where the stop leaves the records the session's images wrote for the sampled lighting: the
// layers' inputs, the volumes' and the strands' records name the last image's textures and buffers
// for as long as the session lives.
test('a stop forgets the records its images wrote for the sampled lighting', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  const { rt, backend } = session
  try {
    await backend.prepare()
    await draw(backend, 3)
    assert.equal(backend.releasePassSlot('sampledLights'), true)
    assert.deepEqual(
      [forgetSampledInputs(rt), forgetVolumeFrame(rt), forgetSampledHair(rt)],
      [false, false, false],
      'none left to forget',
    )
  } finally {
    session.close()
    served.restore()
  }
})
