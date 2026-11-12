// What a capture of the sky reads of the light store (`skyInputsEpoch`, the key of a sky light's
// real-time capture over its backdrop, `encodeSkyLight.ts`): the air, a light of the air, the
// environment and the sun its fog scatters move it; a lamp never does, though it moves the epoch
// every other reader follows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from './store.ts'
import type { SceneLight } from './contracts.ts'
import { validateSceneAtmosphere } from '../core/atmosphere.ts'

const LAMP: SceneLight = {
  id: 'lamp',
  kind: 'point',
  position: [1, 2, 3],
  color: [1, 0.5, 0.25],
  intensity: 4,
  range: 10,
  castsShadow: false,
}

const SUN: SceneLight = {
  id: 'sun',
  kind: 'directional',
  direction: [0, -1, 0],
  color: [1, 1, 1],
  intensity: 1,
  castsShadow: false,
}

test('a lamp changed asks no capture of the sky though the lights changed; the sun turned asks one, the same again none', () => {
  const store = createSceneLightStore()
  store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
  store.add(SUN)
  store.add(LAMP)
  const read = store.skyInputsEpoch,
    epoch = store.epoch
  store.set('lamp', { color: [0, 1, 0] })
  assert.equal(store.epoch, epoch + 1, 'a change of the lights, drawn by every reader of them')
  assert.equal(store.skyInputsEpoch, read, 'none of what the sky is drawn from')
  store.set('sun', { direction: [0, -0.8, 0.6] })
  const turned = store.skyInputsEpoch
  assert.ok(turned > read, 'the sun turned: the sky drawn from it moved')
  store.set('sun', { direction: [0, -0.8, 0.6] })
  assert.equal(store.skyInputsEpoch, turned, 'the same direction again: nothing')
})

test('the environment and the sun its fog scatters move what the sky is drawn from', () => {
  const store = createSceneLightStore()
  store.add({ ...SUN, atmosphereSun: false })
  const before = store.skyInputsEpoch
  store.setEnvironment({ exposure: 1, fog: {} })
  const fogged = store.skyInputsEpoch
  assert.ok(fogged > before, 'the fog the faces are drawn through')
  // The fog's sun with no air: the first directional light, which lights no air (`fogSun.ts`).
  store.set('sun', { intensity: 3 })
  assert.ok(store.skyInputsEpoch > fogged, 'the sun the fog scatters, brighter')
})
