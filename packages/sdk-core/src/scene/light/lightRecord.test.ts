// Every light the store keeps is in one shape, whatever its kind or the fields it names
// (`lightRecord.ts`): a frame reading a field across them reads one shape, and boxes no number.
// The host's copy holds what it named, as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from './store.ts'
import { cloneSceneLight } from './clone.ts'
import { validateSceneLight } from './validate.ts'
import type { SceneLight } from './contracts.ts'

const SUN: SceneLight = {
  ...{ id: 'sun', kind: 'directional', direction: [0, -1, 0.2], color: [1, 1, 1] },
  ...{ castsShadow: true, shadowBias: 0.7 },
}
const LAMP: SceneLight = {
  ...{ id: 'lamp', kind: 'point', position: [1, 2, 3], range: 12.5, color: [1, 0.5, 0.25] },
  ...{ castsShadow: false, emitterRadius: 0.25 },
}

test('the store keeps every light in one shape, and hands the host the fields it named', () => {
  const store = createSceneLightStore()
  store.add(SUN)
  store.add(LAMP)
  store.set('lamp', { intensity: 4 })
  const sun = store.light('sun')!,
    lamp = store.light('lamp')!
  assert.deepEqual(Object.keys(sun), Object.keys(lamp), 'one order of every field')
  assert.equal(lamp.emitterRadius, 0.25)
  assert.equal(sun.emitterRadius, undefined, 'a field the sun names none')
  assert.deepEqual(
    cloneSceneLight(sun),
    cloneSceneLight(validateSceneLight(SUN)),
    'the copy of the fields the light names',
  )
})
