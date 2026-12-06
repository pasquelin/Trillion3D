// A family's object written with a field none of its rules hold (`world.cut = { … }`, `ruledSwitches`'s `set`): the field is said by name,
// once a world and a family, never thrown — the object's other fields are taken —, with the world member a placed option is
// written through. `Fields.settings.set` refuses the same name, a `TypeError`. A setting written under the name it had before
// it was renamed is no unknown one: it is read under its new name (`api/renamedSettings.test.ts`); one the family holds under
// neither is said by the name the page wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldSwitches } from './switches.ts'
import { memberOf } from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { RENAMED } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { oldNames } from '../../../../sdk-core/src/contracts/renamedNames.fixture.ts'

type Family = { get(field: string): unknown; set(options: Record<string, unknown>): void }

/** A world's families, no session read their settings. */
function familiesOfAWorld() {
  const runtime = { explorer: null, invalidate() {} }
  const switches = worldSwitches({}, () => runtime, { last: null } as never)
  return switches.families as unknown as Record<string, Family>
}

const CUT = `world.${memberOf('cut')}`

/** What `console.warn`, mocked as `warned`, was told, in order. */
const saidOf = (warned: { mock: { calls: readonly { arguments: readonly unknown[] }[] } }) =>
  warned.mock.calls.map(({ arguments: [text] }) => String(text))

test('a field none of a family’s rules hold is said once by name, a world, the object’s other fields taken, nothing thrown', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const said = () => saidOf(warned)
  const { cut } = familiesOfAWorld()
  const held = cut.get('cutClipPlaneCulling')
  cut.set({ cutClipPlaneCulling: !held, cutFog: 1 })
  assert.equal(cut.get('cutClipPlaneCulling'), !held, 'the known field taken')
  assert.deepEqual(said(), [
    `[trillion3d] unknown setting "cutFog" in ${CUT}; the object's other settings are taken`,
  ])
  cut.set({ cutFog: 2 })
  cut.set({ cutFog: 3, cutClipPlaneCulling: held })
  assert.equal(said().length, 1, 'said once a world')
  assert.equal(cut.get('cutClipPlaneCulling'), held)
  cut.set({ cutHaze: 1 })
  assert.equal(said().length, 2, 'another name: said')
  familiesOfAWorld().cut.set({ cutFog: 1 })
  assert.equal(said().length, 3, 'another world: said there')
})

test('a renamed field none of a family’s rules hold is said by the name the page wrote, with the one it took', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const said = () => saidOf(warned).filter((text) => text.includes(CUT))
  const { cut } = familiesOfAWorld()
  cut.set({ contactShadowBendMaxLights: 4 })
  assert.deepEqual(said(), [
    `[trillion3d] unknown setting "contactShadowBendMaxLights" (now "contactShadowMaxLights") in ${CUT}; the object's other settings are taken`,
  ])
  cut.set({ contactShadowBendMaxLights: 5 })
  assert.equal(said().length, 1, 'said once a world')
})

test('a world option placed in a family, written in its object, is told the world member that writes it', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  familiesOfAWorld().cut.set({ pixelError: 2 })
  assert.deepEqual(saidOf(warned), [
    `[trillion3d] "pixelError" is not a setting of ${CUT}: it is written through world.pixelError; the object's other settings are taken`,
  ])
})

test('a setting the engine removed is said removed, once, under its name and under the name it had before it was renamed', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const ATLAS = `world.${memberOf('surfaceAtlas')}`
  const removed = 'surfaceAtlasFeedbackResLevelBias'
  const old = oldNames(RENAMED.key).get(removed)!
  const { surfaceAtlas } = familiesOfAWorld()
  const held = surfaceAtlas.get('surfaceAtlasFeedbackHiResLevelBias')
  surfaceAtlas.set({ [removed]: 0 })
  surfaceAtlas.set({ [old]: 0, surfaceAtlasFeedbackHiResLevelBias: 2 })
  assert.equal(
    surfaceAtlas.get('surfaceAtlasFeedbackHiResLevelBias'),
    2,
    'the other settings taken',
  )
  assert.notEqual(held, 2)
  // The family says the name the page wrote; the old name is said where it is read (`currentKeys`), never again by the family.
  assert.deepEqual(saidOf(warned), [
    `[trillion3d] removed setting "${removed}" left out of the object written to ${ATLAS}; the object's other settings are taken`,
    `[trillion3d] "${old}" was removed: left out`,
  ])
})

// A removed setting written in a family never its own is said left out of the object written, never
// removed from that family: the engine keeps no family of a removed setting.
test('a setting the engine removed, written in another family, is not said removed from it', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  familiesOfAWorld().cut.set({ surfaceAtlasFeedbackResLevelBias: 0 })
  assert.deepEqual(saidOf(warned), [
    `[trillion3d] removed setting "surfaceAtlasFeedbackResLevelBias" left out of the object written to ${CUT}; the object's other settings are taken`,
  ])
})
