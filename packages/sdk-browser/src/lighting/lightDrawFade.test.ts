// A light that fades before its draw distance (`SceneLight.maxDistanceFadeRange`): the view scales its strength by the share it leaves it,
// in the pass that decides which lights it draws, and sends the records that changed; a light with no fade range keeps its strength.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCENE_LIGHT_FLOATS, type SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_FIELD, baseOf } from '../../../sdk-core/src/scene/light/fields.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { LIGHT_BUFFER_AT } from '../frame/backend/state/lightBufferLayout.ts'
import { createDrawnLights, drawLights, lightFade } from './lightDrawRange.ts'
import { pointLight } from '../../../sdk-core/src/scene/light/store.fixture.ts'

const lamp = (id: string, z: number, more: Partial<SceneLight> = {}) =>
  pointLight({ id, position: [0, 0, z], range: 100, intensity: 8, maxDrawDistance: 40, ...more })

test('a light fading before its draw distance keeps the share the view leaves it, the others their strength', () => {
  const fake = fakeDevice()
  const store = createSceneLightStore()
  store.setRangeView({ lightMinScreenRadius: 0, lightCutoffDistanceScale: 1 })
  const fading = store.add(lamp('fading', -36, { maxDistanceFadeRange: 8 }))
  const cut = store.add(lamp('cut', -36))
  const strengthOf = (slot: number) => store.packed[baseOf(slot) + LIGHT_FIELD.intensity]!
  const whole = strengthOf(fading)
  const buffer = fake.device.createBuffer({
    size: LIGHT_BUFFER_AT.items + 8 * SCENE_LIGHT_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const state = createDrawnLights()
  const view = { eye: [0, 0, 0], factor: 1, lights: store }
  // 36 m from the eye, 4 m before its 40 m: half of its 8 m fade crossed.
  assert.equal(lightFade(fading, view), 0.5)
  assert.equal(lightFade(fading, undefined), 1, 'an orthographic view leaves it whole')
  drawLights(fake.device, buffer, store, state, view)
  assert.equal(strengthOf(fading), Math.fround(whole * 0.5))
  assert.equal(strengthOf(cut), whole, 'a light with no fade range is cut whole, its strength kept')
  assert.deepEqual(
    fake.writes.map(({ offset }) => offset),
    [LIGHT_BUFFER_AT.items + fading * SCENE_LIGHT_FLOATS * 4],
    'the faded record alone goes up',
  )
  // The eye backs off 10 m: 46 m from it, past its draw distance; then 26 m short of it, whole again.
  drawLights(fake.device, buffer, store, state, { ...view, eye: [0, 0, 10] })
  assert.equal(strengthOf(fading), 0, 'past its draw distance it has faded to nothing')
  drawLights(fake.device, buffer, store, state, { ...view, eye: [0, 0, -10] })
  assert.equal(strengthOf(fading), whole)
})
