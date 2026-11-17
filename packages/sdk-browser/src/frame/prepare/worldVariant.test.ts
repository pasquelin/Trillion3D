// What the world asks of the blend programs (`worldVariant`) is read at every frame's entry (`followBlendWorld`): kept while nothing it reads
// moved — the settings' revision, the water's exclusion volumes, the device —, so that entries at rest make no variant; a setting written
// makes it again, once; so do a volume placed or taken away with no setting written, and a device given or lost. A build refused for one
// variant, and a feedback variant set aside for another, are told apart by the whole variant (`sameVariant`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { blendWorldLanding, followBlendWorld } from '../../blend/growth.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { worldVariant } from './contractLight.ts'
import { followFeedback, wantsFeedback, type FeedbackAside } from './feedbackVariant.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The kit's device, binding the ten storage buffers a fragment stage the sorting asks and the sampled textures of the blends with every
 *  feature granted, the collect's depth among them (`grantsOit`). */
const GRANTS = {
  ...BACKEND,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}

test('frame entries at rest make no variant of the world; a setting written makes one, then it is kept again', async () => {
  const { rt, gpu } = await drawnQuad()
  // A session's context is tracked (`session/engine.ts`): its writers move the revision the variant is kept by.
  trackSettings(rt.context)
  const kept = worldVariant(rt)
  for (let entry = 0; entry < 100; entry++) {
    followBlendWorld(rt, gpu.device)
    assert.equal(worldVariant(rt), kept, `entry ${entry}: the variant kept`)
  }
  settingsWritten(rt.context)
  const made = worldVariant(rt)
  assert.notEqual(made, kept, 'a setting written: made again')
  assert.deepEqual(made, kept, 'the same verdicts')
  assert.equal(worldVariant(rt), made, 'and kept again')
})

test('a water exclusion volume placed at rest, no setting written, asks the cut; taken away, no more', async () => {
  const { rt } = await drawnQuad()
  trackSettings(rt.context)
  // A body of water drawn by the image, in a world of its own.
  const world = { pose() {}, posed() {}, structure() {}, content() {} } as unknown as SceneLink
  const body = new Object3D()
  body._link = world
  rt.blendState.waterItems.push({ drawSource: { node: body } } as never)
  rt.blendState.waterRanks.push(0)
  rt.run.frame++
  assert.equal(worldVariant(rt).exclusion, false, 'no volume: no cut')
  const volume = new WaterExclusionVolume()
  volume._link = world
  rt.run.frame++
  assert.equal(worldVariant(rt).exclusion, true, 'the volume placed: the cut asked')
  volume._link = null
  rt.run.frame++
  assert.equal(worldVariant(rt).exclusion, false, 'the volume gone: no cut')
})

test('a device lost or given, no setting written, asks the sorting by what the device binds', async () => {
  const { rt, gpu } = await drawnQuad({}, undefined, GRANTS)
  Object.assign(rt.context, { sortedTranslucentPixels: true })
  trackSettings(rt.context)
  assert.equal(worldVariant(rt).oit, true, 'the device binds the sorted buffers')
  rt.gpu.device = undefined
  assert.equal(worldVariant(rt).oit, false, 'no device: no sorting asked')
  rt.gpu.device = gpu.device
  assert.equal(worldVariant(rt).oit, true, 'the device given: the sorting asked again')
})

test('a build refused for one variant of the world keeps no other variant from being built at the same plan', async () => {
  installGpuGlobals()
  const { device } = fakeDevice(GRANTS)
  const refused: string[] = []
  // Programs in place made with neither the sorting nor the object shadow; their build again refused (`buildBlendPipelines`), as a
  // device refuses it. The context is a kit's, read each time.
  const context = {
    shadowVirtualEnable: false,
    translucentObjectShadows: false,
    sortedTranslucentPixels: true,
  }
  const rt = {
    context,
    gpu: { device },
    vis: { blendPipelines: { world: { exclusion: false, objectShadow: false, oit: false } } },
    blendState: { planPass: 3, blendGpu: [], waterItems: [], waterRanks: [] },
    run: { frame: 1, gate: { resourcesChanged() {} } },
    diag: { diagnosticFailure: (phase: string) => void refused.push(phase) },
  } as unknown as WebgpuPagesRuntime
  await blendWorldLanding(rt)
  assert.deepEqual(refused, ['forward-material-pipeline-failed'], 'the sorting’s variant refused')
  assert.equal(blendWorldLanding(rt), undefined, 'that variant, at that plan: not built again')
  context.translucentObjectShadows = true
  assert.equal(rt.blendState.planPass, 3, 'the same plan')
  const landing = blendWorldLanding(rt)
  assert.ok(landing, 'another variant at the same plan: built')
  await landing
  assert.equal(refused.length, 2)
})

test('a feedback variant set aside for another variant of the world is made again, never installed', async () => {
  const { rt, gpu } = await drawnQuad()
  const now = worldVariant(rt),
    classes = rt.vis.shadeClasses
  const aside: FeedbackAside = {
    feedback: wantsFeedback(rt),
    emissiveAo: rt.vis.writesEmissiveAo,
    transmits: !!rt.vis.blendPipelines?.transmission,
    // Built while the world held a water exclusion volume it holds no more.
    world: {
      exclusion: !now.exclusion,
      objectShadow: !!rt.vis.blendPipelines?.world.objectShadow,
      oit: !!rt.vis.blendPipelines?.world.oit,
    },
    set: { shadeClasses: new Map() as never, blendPipelines: undefined },
  }
  rt.vis.feedbackAside = aside
  followFeedback(rt, gpu.device)
  assert.notEqual(
    rt.vis.feedbackAside,
    aside,
    'set aside again for the world’s variant, or dropped',
  )
  assert.equal(rt.vis.shadeClasses, classes, 'the set made for the other variant never installed')
})
