// The one pass the per-light path falls back to (`projectsOnePass`) is made at the open in the variants the session's features ask
// (`onePassVariantsAhead`): with `shadowOnePassProjection` off and a feature that lays the local lights' shadows into the capsules'
// layers — here the first-person objects' local self shadow —, the capsule layers' variant is compiled before the first image; with
// the setting on, or no such feature, it is not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { drawnQuad } from '../../../../frame/backend/drawnQuad.fixture.ts'
import type { EngineContext } from '../../../../session/engine/types.ts'
import { vsmSunLevels } from '../mapSettings.ts'
import { onePassMaskFormat } from '../projection/maskFormat.ts'
import { localsPipeline, pipelinesFor } from '../projection/projectionPipelines.ts'
import { vsmReserveSetLayout } from './vsmBeside.ts'
import { vsmMapSettings } from './vsmFarShadow.ts'

/** The first-person objects' self shadow from the local lights, the shadows on. */
const SELF_SHADOW = {
  shadowQuality: 1,
  shadowFirstPersonSelfShadow: true,
  shadowFirstPersonSelfShadowLightTypes: 1,
}

/** Whether a session opened on the quad with `settings` holds the capsule layers' one pass compiled, of the set the open laid out
 *  (`vsmReserveSetLayout`: no light casts yet) and the packed mask's format. */
async function capsuleVariantMade(settings: Record<string, unknown>) {
  const { rt, gpu } = await drawnQuad(settings as Partial<EngineContext>)
  const layout = vsmReserveSetLayout(rt, vsmSunLevels(vsmMapSettings(rt).shadows))
  const lights = readShadowSetting(rt, 'shadowOnePassProjectionMaxLightsPerPixel')
  const p = pipelinesFor(gpu.device, layout)
  return localsPipeline(p, onePassMaskFormat(lights), 'gbuffer', true).pipeline.ready
}

test('masks of their own and a feature that lays shadows in the capsules’ layers: the open makes that one pass; the setting on, or no such feature, it makes none', async () => {
  const off = { shadowOnePassProjection: false }
  assert.equal(await capsuleVariantMade({ ...SELF_SHADOW, ...off }), true, 'made ahead')
  assert.equal(
    await capsuleVariantMade({ ...SELF_SHADOW, shadowOnePassProjection: true }),
    false,
    'the setting’s own path',
  )
  assert.equal(await capsuleVariantMade({ shadowQuality: 1, ...off }), false, 'nothing asks it')
})
