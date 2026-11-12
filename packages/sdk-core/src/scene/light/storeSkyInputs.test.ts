// What a capture of the sky reads of the light store (`skyInputsEpoch`, the key of a sky light's
// real-time capture over its backdrop, `encodeSkyLight.ts`): every change of a light the sky reads —
// held for an index of the air, or the sun the fog scatters — whichever field, its slice and the
// view's settings folded into its lanes, the air and the environment. Each asks one capture and
// draws the view once; written as it is, neither. A lamp draws the view and asks no capture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from './store.ts'
import type { SceneLight } from './contracts.ts'
import { NO_CONTACT_SHADOW_VIEW } from './contactShadowView.ts'
import { NO_LIGHT_RANGE_VIEW } from './drawRange.ts'
import { ASKED, DRAWN, NOTHING, SUN, lamp, moved, storeUnderAir } from './storeSky.fixture.ts'

test('a lamp changed asks no capture of the sky though the view is drawn; the sun turned asks one, the same again nothing', () => {
  const store = storeUnderAir(false, [SUN, lamp('lamp')])
  assert.deepEqual(
    moved(store, () => store.set('lamp', { color: [0, 1, 0] })),
    DRAWN,
  )
  const turn = { direction: [0, -0.8, 0.6] as [number, number, number] }
  assert.deepEqual(
    moved(store, () => store.set('sun', turn)),
    ASKED,
    'the sun turned',
  )
  assert.deepEqual(
    moved(store, () => store.set('sun', turn)),
    NOTHING,
    'the same again',
  )
})

/** Fields of a sun the faces read beside the atmosphere's block, and some they do not: each asks a
 *  capture, as every field of a light the sky reads does, one added later included. */
const SUN_FIELDS: Partial<SceneLight>[] = [
  // The light of the clouds the faces trace (`encodeCloudsSky.ts`, `lightScales`).
  { cloudScatteredLuminanceScale: [0.2, 0.2, 0.2] },
  // The clouds' shade on the air around the capture (`shadowRunLight.ts`, `airStrength`).
  { cloudShadowOnAtmosphereStrength: 0.3 },
  // The sun's channel in the shadow maps the clouds read (`sunChannelOf`).
  { castsShadow: true },
  { shadowBias: 1.5 },
  // The contact shadow, written by its own path (`setContactShadow`).
  { contactShadowLength: 0.2 },
  { forwardShadingPriority: 3 },
]

test('every field of a sun of the air asks one capture, those the faces read beside the atmosphere’s block included; written as it is, nothing', () => {
  const store = storeUnderAir(false, [SUN, lamp('lamp')])
  for (const patch of SUN_FIELDS) {
    const named = JSON.stringify(patch)
    assert.deepEqual(
      moved(store, () => store.set('sun', patch)),
      ASKED,
      named,
    )
    assert.deepEqual(
      moved(store, () => store.set('sun', patch)),
      NOTHING,
      `${named} again`,
    )
  }
  // The second light of the air, a moon.
  const moon = { ...SUN, id: 'moon', atmosphereSunIndex: 1 as const, intensity: 0.1 }
  assert.deepEqual(
    moved(store, () => store.add(moon)),
    ASKED,
    'a moon added',
  )
  const pale = { cloudScatteredLuminanceScale: [0.5, 0.5, 0.5] as [number, number, number] }
  assert.deepEqual(
    moved(store, () => store.set('moon', pale)),
    ASKED,
    'the moon’s clouds',
  )
  // A directional light the air does not take, with no fog: nothing of it is read.
  const fill = { ...SUN, id: 'fill', atmosphereSun: false }
  assert.deepEqual(
    moved(store, () => store.add(fill)),
    DRAWN,
    'a fill light added',
  )
  assert.deepEqual(
    moved(store, () => store.set('fill', { intensity: 2 })),
    DRAWN,
    'and changed',
  )
})

test('a sun the air stops taking, then takes again, asks one capture each', () => {
  const store = storeUnderAir(false, [SUN])
  assert.deepEqual(
    moved(store, () => store.set('sun', { atmosphereSun: false })),
    ASKED,
    'let go',
  )
  assert.deepEqual(
    moved(store, () => store.set('sun', { atmosphereSun: true })),
    ASKED,
    'taken',
  )
})

test('a light whose kind changes — removed and added again, as the world writes it — asks one capture where it is a sun of the air', () => {
  const store = storeUnderAir(false, [SUN, lamp('x')])
  assert.deepEqual(
    moved(store, () => store.remove('x')),
    DRAWN,
    'the lamp it was',
  )
  const brighter = { ...SUN, id: 'x', intensity: 2 }
  assert.deepEqual(
    moved(store, () => store.add(brighter)),
    ASKED,
    'a sun brighter, taken',
  )
  assert.deepEqual(
    moved(store, () => store.remove('x')),
    ASKED,
    'that sun gone',
  )
  assert.deepEqual(
    moved(store, () => store.add(lamp('x'))),
    DRAWN,
    'a lamp again',
  )
})

test('the sun’s slice, its function and the view’s settings folded into its lanes ask one capture; a lamp’s, or the draw ranges, none', () => {
  const store = storeUnderAir(false, [SUN, lamp('lamp')])
  const sun = store.slotOf('sun'),
    other = store.slotOf('lamp')
  assert.deepEqual(
    moved(store, () => store.assignSlice(sun, 3)),
    ASKED,
    'the sun’s slice',
  )
  assert.deepEqual(
    moved(store, () => store.assignSlice(sun, 3)),
    NOTHING,
    'the same slice',
  )
  assert.deepEqual(
    moved(store, () => store.assignSlice(other, 4)),
    DRAWN,
    'a lamp’s slice',
  )
  assert.deepEqual(
    moved(store, () => store.assignLightFunction(sun, 2)),
    ASKED,
    'its function',
  )
  assert.deepEqual(
    moved(store, () => store.assignLightFunction(other, 1)),
    DRAWN,
    'a lamp’s',
  )
  const shadows = () => store.setShadowView({ dynamicShadows: false })
  assert.deepEqual(moved(store, shadows), ASKED, 'the dynamic shadows off: the kind words')
  assert.deepEqual(moved(store, shadows), NOTHING, 'the same view')
  const contacts = { ...NO_CONTACT_SHADOW_VIEW, contactShadows: false }
  assert.deepEqual(
    moved(store, () => store.setContactShadowView(contacts)),
    ASKED,
    'contacts',
  )
  const ranges = { ...NO_LIGHT_RANGE_VIEW, lightMaxDrawDistanceScale: 2 }
  assert.deepEqual(
    moved(store, () => store.setRangeView(ranges)),
    DRAWN,
    'the CPU’s lanes',
  )
  const lamps = storeUnderAir(false, [lamp('lamp')])
  const off = () => lamps.setShadowView({ dynamicShadows: false })
  assert.deepEqual(moved(lamps, off), DRAWN, 'lamps alone: a fold reads nothing of the sky')
})

test('the sun the fog scatters, a light the air does not take, asks a capture under fog and none without', () => {
  const store = createSceneLightStore()
  store.add({ ...SUN, atmosphereSun: false })
  assert.deepEqual(
    moved(store, () => store.set('sun', { intensity: 2 })),
    DRAWN,
    'no fog',
  )
  const fogged = () => store.setEnvironment({ exposure: 1, fog: {} })
  assert.deepEqual(moved(store, fogged), ASKED, 'the fog the faces are drawn through')
  assert.deepEqual(
    moved(store, () => store.set('sun', { intensity: 3 })),
    ASKED,
    'brighter',
  )
  const shade = { cloudScatteredLuminanceScale: [0.5, 0.5, 0.5] as [number, number, number] }
  assert.deepEqual(
    moved(store, () => store.set('sun', shade)),
    ASKED,
    'whichever field',
  )
})

test('the air turned off and the lights of the air held for airless clouds ask one capture each', () => {
  const store = storeUnderAir(false, [SUN])
  assert.deepEqual(
    moved(store, () => store.setAirOn(false)),
    ASKED,
    'the air off',
  )
  assert.deepEqual(
    moved(store, () => store.setAirOn(false)),
    NOTHING,
    'off again',
  )
  assert.deepEqual(
    moved(store, () => store.setAirlessSuns(true)),
    ASKED,
    'the clouds’ suns',
  )
  assert.deepEqual(
    moved(store, () => store.setView('unlit')),
    DRAWN,
    'the lighting view',
  )
})
