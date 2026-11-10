// A light record's barn doors (a rect's), its classic shadow's sharpening (any kind's) and its fade before its draw distance (a point,
// spot or rect's): validated, compared, packed where the shaders and the view read them, and the fade folded into the strength a view
// leaves the light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DRAW_FADE_RANGE, DRAW_LANES, DRAW_STRENGTH, LIGHT_FIELD, baseOf } from './fields.ts'
import { createSceneLightStore } from './store.ts'
import { drawFade } from './drawRange.ts'
import { LIGHT } from './store.fixture.ts'
import type { SceneLight } from './contracts.ts'

const RECT: SceneLight = {
  id: 'r0',
  kind: 'rect',
  position: [0, 2, 0],
  direction: [0, -1, 0],
  right: [1, 0, 0],
  size: [1, 0.5],
  color: [1, 1, 1],
  intensity: 10,
  range: 8,
  castsShadow: false,
}

test('a rect’s doors are packed beside its face, both lanes 0 while they shade nothing', () => {
  const store = createSceneLightStore()
  store.add({ ...RECT })
  const lane = (field: number) => store.packed[baseOf(store.slotOf('r0')) + field]
  assert.deepEqual([lane(LIGHT_FIELD.barnDoorCosine), lane(LIGHT_FIELD.barnDoorLength)], [0, 0])
  store.set('r0', { barnDoorAngle: 30, barnDoorLength: 0.5 })
  assert.ok(Math.abs(lane(LIGHT_FIELD.barnDoorCosine) - Math.cos(Math.PI / 6)) < 1e-7)
  assert.equal(lane(LIGHT_FIELD.barnDoorLength), 0.5)
  // Folded flat (88° and more) or of no length, the doors shade nothing.
  for (const patch of [{ barnDoorAngle: 88 }, { barnDoorAngle: 90 }, { barnDoorLength: 0 }]) {
    store.set('r0', { barnDoorAngle: 30, barnDoorLength: 0.5, ...patch })
    assert.deepEqual([lane(LIGHT_FIELD.barnDoorCosine), lane(LIGHT_FIELD.barnDoorLength)], [0, 0])
  }
})

test('the doors are a rect’s alone and take their ranges; a change of them is a change of the light', () => {
  const store = createSceneLightStore()
  store.add({ ...RECT })
  for (const bad of [-1, 91, NaN])
    assert.throws(() => store.set('r0', { barnDoorAngle: bad }), /barnDoorAngle/)
  assert.throws(() => store.set('r0', { barnDoorLength: -0.1 }), /barnDoorLength/)
  assert.throws(
    () => store.add({ ...LIGHT, barnDoorAngle: 30 }),
    /barnDoorAngle exists only for a rect/,
  )
  const epoch = store.epoch
  store.set('r0', { barnDoorAngle: 88, barnDoorLength: 0.2 })
  assert.equal(store.epoch, epoch, 'the defaults set again are no change')
  store.set('r0', { barnDoorLength: 0.3 })
  assert.equal(store.epoch, epoch + 1)
})

test('a light’s classic shadow sharpening is any kind’s, from 0 to 1, and a change of the light', () => {
  const store = createSceneLightStore()
  store.add({ ...LIGHT })
  const epoch = store.epoch
  store.set('l0', { shadowSharpen: 0 })
  assert.equal(store.epoch, epoch)
  store.set('l0', { shadowSharpen: 0.4 })
  assert.equal(store.epoch, epoch + 1)
  assert.equal(store.light('l0')!.shadowSharpen, 0.4)
  for (const bad of [-0.1, 1.5])
    assert.throws(() => store.set('l0', { shadowSharpen: bad }), /shadowSharpen/)
})

test('a light fades out linearly over the range before its draw distance, whole before it and with none', () => {
  assert.equal(drawFade(100, 0, 5), 1, 'no draw distance')
  assert.equal(drawFade(100, 20, 0), 1, 'no fade range')
  assert.equal(drawFade(10 * 10, 20, 5), 1)
  assert.equal(drawFade(17 * 17, 20, 5), 0.6)
  assert.equal(drawFade(20 * 20, 20, 5), 0)
  assert.equal(drawFade(30 * 30, 20, 5), 0)
})

test('the fade range rides in the draw lanes with the whole strength, and a view’s share scales the strength lane alone', () => {
  const store = createSceneLightStore()
  store.add({ ...LIGHT, maxDrawDistance: 20, maxDistanceFadeRange: 5 })
  const slot = store.slotOf('l0')
  const strength = store.packed[baseOf(slot) + LIGHT_FIELD.intensity]!
  assert.equal(store.draw[slot * DRAW_LANES + DRAW_FADE_RANGE], 5)
  assert.equal(store.draw[slot * DRAW_LANES + DRAW_STRENGTH], strength)
  const epoch = store.epoch
  assert.equal(store.assignFade(slot, 0.5), true)
  assert.equal(store.packed[baseOf(slot) + LIGHT_FIELD.intensity], Math.fround(strength * 0.5))
  assert.equal(store.assignFade(slot, 0.5), false, 'the same share writes nothing')
  assert.equal(store.epoch, epoch, 'a view’s share is no change of the lights')
  store.assignFade(slot, 1)
  assert.equal(store.packed[baseOf(slot) + LIGHT_FIELD.intensity], strength)
  store.set('l0', { maxDistanceFadeRange: 6 })
  assert.equal(store.epoch, epoch + 1, 'another fade range is a change of the light')
  assert.equal(store.draw[slot * DRAW_LANES + DRAW_FADE_RANGE], 6)
  // The view's scale on the draw distances scales the fade's range with them (`LightRendering.cpp`, `GetLightFadeFactor`).
  store.setRangeView({ lightMinScreenRadius: 0.03, lightMaxDrawDistanceScale: 2.5 })
  assert.equal(store.draw[slot * DRAW_LANES + DRAW_FADE_RANGE], 15)
  assert.throws(() => store.set('l0', { maxDistanceFadeRange: -1 }), /maxDistanceFadeRange/)
  assert.throws(
    () =>
      store.add({
        ...LIGHT,
        id: 's',
        kind: 'directional',
        position: undefined,
        range: undefined,
        direction: [0, -1, 0],
        maxDistanceFadeRange: 1,
      }),
    /maxDistanceFadeRange exists only for a point, a spot or a rect/,
  )
})
