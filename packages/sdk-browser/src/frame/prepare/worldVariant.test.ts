// What the world asks of the blend programs (`worldVariant`) is read at every frame's entry (`followBlendWorld`): kept while nothing it reads
// moved — the settings' revision, the water's exclusion volumes, the device —, so that entries at rest make no variant; a setting written
// makes it again, once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { followBlendWorld } from '../../blend/growth.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { worldVariant } from './contractLight.ts'

test('frame entries at rest make no variant of the world; a setting written makes one, then it is kept again', async () => {
  const { rt, gpu } = await drawnQuad()
  // A session's context is tracked (`session/engine.ts`): its writers move the revision the variant is kept by.
  trackSettings(rt.context)
  const kept = worldVariant(rt)
  for (let entry = 0; entry < 100; entry++) {
    followBlendWorld(rt, gpu.device)
    assert.equal(worldVariant(rt), kept, `entry ${entry}: the variant kept`)
  }
  settingsWritten()
  const made = worldVariant(rt)
  assert.notEqual(made, kept, 'a setting written: made again')
  assert.deepEqual(made, kept, 'the same verdicts')
  assert.equal(worldVariant(rt), made, 'and kept again')
})
