// A family's object written with a field none of its rules hold (`world.cut = { … }`, `ruledSwitches`'s `set`): the field is said by name,
// once a world and a family, never thrown — the object's other fields are taken —, with the name a renamed setting took
// (`RENAMED_SETTINGS`) or the world member a placed option is written through. `Fields.settings.set` refuses the same name, a `TypeError`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldSwitches } from './switches.ts'
import { worldFamilies } from './ruledSwitches.ts'
import { createWorldSettings } from './settings.ts'
import { RENAMED_SETTINGS } from '../../../../sdk-core/src/contracts/renamedSettings.ts'
import { flagSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { memberOf } from '../../../../sdk-core/src/runtime/settingFamilies.ts'

type Family = { get(field: string): unknown; set(options: Record<string, unknown>): void }

/** A world's families, no session read their settings. */
function familiesOfAWorld() {
  const runtime = { explorer: null, invalidate() {} }
  const switches = worldSwitches({}, () => runtime, { last: null } as never)
  return switches.families as unknown as Record<string, Family>
}

const CUT = `world.${memberOf('cut')}`

test('a field none of a family’s rules hold is said once by name, a world, the object’s other fields taken, nothing thrown', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const said = () => warned.mock.calls.map(({ arguments: [text] }) => String(text))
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

test('a world option placed in a family, written in its object, is told the world member that writes it', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  familiesOfAWorld().cut.set({ pixelError: 2 })
  assert.deepEqual(
    warned.mock.calls.map(({ arguments: [text] }) => String(text)),
    [
      `[trillion3d] "pixelError" is not a setting of ${CUT}: it is written through world.pixelError; the object's other settings are taken`,
    ],
  )
})

test('a renamed setting written by its old name is told the name it took, where its family holds that name', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const said = () => warned.mock.calls.map(({ arguments: [text] }) => String(text))
  // A family that holds every new name: what the families will be once each rename has landed.
  const rules = Object.fromEntries(
    Object.values(RENAMED_SETTINGS).map((name) => [name, flagSetting(name, false)]),
  )
  const table = { renamed: { rules, group: null } }
  const { renamed } = worldFamilies(createWorldSettings(), table) as unknown as Record<
    string,
    Family
  >
  for (const [old, name] of Object.entries(RENAMED_SETTINGS)) {
    renamed.set({ [old]: true })
    assert.equal(
      said().at(-1),
      `[trillion3d] unknown setting "${old}" in world.renamed; did you mean "${name}"? The object's other settings are taken`,
    )
  }
  assert.equal(said().length, Object.keys(RENAMED_SETTINGS).length)
  // A family that does not hold the new name suggests none.
  const [old] = Object.keys(RENAMED_SETTINGS)
  familiesOfAWorld().cut.set({ [old!]: 1 })
  assert.equal(
    said().at(-1),
    `[trillion3d] unknown setting "${old}" in ${CUT}; the object's other settings are taken`,
  )
})
