// The one pass the per-light path falls back to is started among the programs no frame waits for (`startOnePassVariants`, read by
// `startProgramsAhead`), never by the open: a session opened with masks of their own and a feature that lays shadows into the capsules'
// layers waits for no such variant. The frame entries start the variant the set's last projection named — over the capsules' layers,
// with the strands' shadow, both — and the suns' strands pass where a sun projects, none held; nothing with the setting on, with no
// shadowed local light, or for the plain variant, the set's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../../../lighting/deferred/compileLedger.ts'
import { drawnQuad } from '../../../../frame/backend/drawnQuad.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { EngineContext } from '../../../../session/engine/types.ts'
import { pagedShadowSunLevels } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { localsPipeline, pipelinesFor, sunsHairPass } from '../projection/projectionPipelines.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { startOnePassVariants } from './onePassAhead.ts'
import type { OnePassVariant } from './pagedShadowAskProjection.ts'
import { pagedShadowReserveSetLayout } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowBeside.ts'
import { pagedShadowMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'

test('a session opened with masks of their own and the first-person local self shadow waits for no capsule layers’ one pass: the open neither makes nor starts it', async () => {
  const { rt, gpu } = await drawnQuad({
    ...{ shadowQuality: 1, shadowOnePassProjection: false },
    ...{ shadowFirstPersonSelfShadow: true, shadowFirstPersonSelfShadowLightTypes: 1 },
  } as Partial<EngineContext>)
  const layout = pagedShadowReserveSetLayout(
    rt,
    pagedShadowSunLevels(pagedShadowMapSettings(rt).shadows),
  )
  const lights = readShadowSetting(rt, 'shadowOnePassProjectionMaxLightsPerPixel')
  const p = pipelinesFor(gpu.device, layout)
  const capsule = localsPipeline(p, onePassMaskFormat(lights), 'gbuffer', true).pipeline
  await pipelinesSettled(gpu.device)
  assert.equal(capsule.ready, false)
})

/** The pipelines started by a frame entry of a session past its first image whose set's last projection named `variant`, under
 *  `context`, with `shadowedLocals` shadowed local lights: whether the entry held a frame, and which of the variants compiled. */
async function startedFor(
  variant: Partial<OnePassVariant>,
  context: object = { shadowOnePassProjection: false },
  shadowedLocals = 1,
) {
  const { device } = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 10 } })
  noteFirstImage(device)
  const res = createPagedShadowResources(device, { coverMode: 'suns', fullMapCapacity: 7 })
  const named = { format: 'r32uint', capsule: false, hair: false, suns: false, ...variant }
  const rt = {
    ...{ gpu: { device }, context },
    lights: { pagedShadow: { res, frameScratch: { variant: named } }, store: { shadowedLocals } },
  } as unknown as WebgpuPagesRuntime
  startOnePassVariants(rt)
  const held = pipelinesCompiling(device)
  await pipelinesSettled(device)
  const p = pipelinesFor(device, res.layout)
  const made = (capsule: boolean, hair: boolean) =>
    localsPipeline(p, 'r32uint', 'gbuffer', capsule, hair).pipeline.ready
  return {
    held,
    made: [made(true, false), made(false, true), made(true, true), sunsHairPass(p).pipeline.ready],
  }
}

test('a frame entry starts the one pass the last projection named, none held: the capsules’ layers, the strands’ shadow and the suns’ strands pass where a sun projects, both', async () => {
  const none = [false, false, false, false]
  assert.deepEqual(await startedFor({ capsule: true }), {
    held: false,
    made: [true, false, false, false],
  })
  assert.deepEqual((await startedFor({ hair: true, suns: true })).made, [false, true, false, true])
  assert.deepEqual((await startedFor({ hair: true })).made, [false, true, false, false], 'no sun')
  const both = (await startedFor({ capsule: true, hair: true })).made
  assert.deepEqual(both, [false, false, true, false], 'the variant of both')
  assert.deepEqual((await startedFor({})).made, none, 'the plain one: the set’s own')
  const on = { shadowOnePassProjection: true }
  assert.deepEqual((await startedFor({ capsule: true }, on)).made, none, 'the setting on')
  const noLocal = await startedFor({ capsule: true }, undefined, 0)
  assert.deepEqual(noLocal.made, none, 'no shadowed local light')
})
