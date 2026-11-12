// What the world asks of the blend programs (`worldVariant`) is read at every frame's entry (`followBlendWorld`): kept while nothing it reads
// moved — the settings' revision, the water's exclusion volumes, the device —, so that entries at rest make no variant; a setting written
// makes it again, once; so do a volume placed or taken away with no setting written, and a device given or lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { followBlendWorld } from '../../blend/growth.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { worldVariant } from './contractLight.ts'
import { BLEND_SAMPLED_TEXTURES_ASKED } from '../../gpu/core/stageStorage.ts'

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
  // The kit's device, binding the ten storage buffers a fragment stage the sorting asks and the sampled textures the engine asks of an
  // adapter, the collect's depth among them (`grantsOit`).
  const grants = {
    ...BACKEND,
    limits: {
      ...BACKEND.limits,
      maxStorageBuffersPerShaderStage: 10,
      maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ASKED,
    },
  }
  const { rt, gpu } = await drawnQuad({}, undefined, grants)
  Object.assign(rt.context, { oitSortedPixels: true })
  trackSettings(rt.context)
  assert.equal(worldVariant(rt).oit, true, 'the device binds the sorted buffers')
  rt.gpu.device = undefined
  assert.equal(worldVariant(rt).oit, false, 'no device: no sorting asked')
  rt.gpu.device = gpu.device
  assert.equal(worldVariant(rt).oit, true, 'the device given: the sorting asked again')
})
