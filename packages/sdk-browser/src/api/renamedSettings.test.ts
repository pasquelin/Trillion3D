// A world's settings written under the names they had before the engine renamed them (`RENAMED.key`,
// `RENAMED.family`, `RENAMED_VALUES`) read as their twins written under the new names: given to
// `createWorld`, written in a family's object (`world.film = { … }`), by name (`Fields.settings`,
// the family renamed too), a renamed value of a setting as its new value. Where both names are
// given, the new one holds. Each old name is said once on the console.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED, RENAMED_VALUES } from '../../../sdk-core/src/contracts/renamedNames.ts'
import { oldNames } from '../../../sdk-core/src/contracts/renamedNames.fixture.ts'
import type { SettingRule } from '../../../sdk-core/src/contracts/settingRules.ts'
import {
  familyOfSetting,
  memberOf,
  SETTING_FAMILIES,
  type FamilyTable,
} from '../../../sdk-core/src/runtime/settingFamilies.ts'
import type { World } from '../session/world/world.ts'
import { another } from './anotherSetting.fixture.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { headless, type Headless } from './headlessFamily.ts'

let byName: Fields, createWorld: Headless['createWorld']
before(async () => {
  byName = await fields()
  createWorld = (await headless()).createWorld
})

const TABLE: FamilyTable = SETTING_FAMILIES
/** Each renamed setting as `[family, old, name]`: every row of `RENAMED.key` a family's rule took. */
const ROWS: (readonly [family: string, old: string, name: string])[] = Object.entries(
  RENAMED.key,
).flatMap(([old, name]) => {
  const family = familyOfSetting(name)
  return family ? [[family, old, name] as const] : []
})
/** The old name of each family renamed, by its new name. */
const OLD_FAMILY = oldNames(RENAMED.family)

const ruleOf = (family: string, field: string) =>
  (TABLE[family as keyof FamilyTable].rules as Record<string, SettingRule>)[field]!
/** `world`, its members named as a page's code names them. */
const memberIn = (world: World) => world as unknown as Record<string, unknown>

/** For each family, its renamed settings `[old, name]` and a value each takes besides the one a
 *  world made with none reads. */
function givenByFamily() {
  const fresh = createWorld()
  const families = new Map<string, [old: string, name: string, value: unknown][]>()
  for (const [family, old, name] of ROWS) {
    const value = another(ruleOf(family, name), byName.settings.get(fresh, family, name))
    assert.notEqual(value, undefined, `${name}: a value it takes besides its default`)
    const rows = families.get(family) ?? []
    rows.push([old, name, value])
    families.set(family, rows)
  }
  fresh.dispose()
  return families
}

test('the table renames settings the families hold', () => {
  assert.ok(ROWS.length > 600, `${ROWS.length} renamed settings a family holds`)
  for (const [, old] of ROWS)
    assert.equal(familyOfSetting(old), undefined, `${old}: no rule keeps it`)
})

test('an old name and its new one both given: the new one holds, the old one said', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const [family, old, name] = ROWS[0]!
  const fresh = createWorld()
  const rule = ruleOf(family, name)
  const first = another(rule, byName.settings.get(fresh, family, name))
  const second = another(rule, first)
  const world = createWorld(null, { [old]: first, [name]: second })
  assert.deepEqual(byName.settings.get(world, family, name), second, `${name} holds`)
  assert.deepEqual(
    warned.mock.calls.map(({ arguments: [text] }) => String(text)),
    [`[trillion3d] "${old}" is now "${name}", given too: "${name}" holds and "${old}" is left out`],
  )
  for (const made of [fresh, world]) made.dispose()
})

test('every renamed setting given to createWorld under its old name reads as given under its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [family, rows] of givenByFamily()) {
    const byOld = createWorld(null, Object.fromEntries(rows.map(([old, , value]) => [old, value])))
    const byNew = createWorld(
      null,
      Object.fromEntries(rows.map(([, name, value]) => [name, value])),
    )
    for (const [old, name, value] of rows) {
      assert.deepEqual(byName.settings.get(byNew, family, name), value, `${name}: given`)
      assert.deepEqual(byName.settings.get(byOld, family, name), value, `${old} read as ${name}`)
    }
    for (const made of [byOld, byNew]) made.dispose()
  }
})

test('every renamed setting written in its family’s object under its old name reads as its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  let written = 0
  for (const [family, rows] of givenByFamily()) {
    const { named, world: carried } = TABLE[family as keyof FamilyTable]
    if (named || !carried) continue
    const world = createWorld()
    memberIn(world)[memberOf(family)] = Object.fromEntries(
      rows.map(([old, , value]) => [old, value]),
    )
    for (const [old, name, value] of rows) {
      assert.deepEqual(byName.settings.get(world, family, name), value, `${old} read as ${name}`)
      written++
    }
    world.dispose()
  }
  assert.ok(written > 0, 'some family is written as an object')
})

test('every renamed family written and read on the world under its old name is its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  const fresh = createWorld()
  let written = 0
  for (const [old, family] of Object.entries(RENAMED.family)) {
    const { named, world: carried, rules } = TABLE[family]
    if (!carried) continue
    const world = createWorld()
    const page = memberIn(world)
    assert.deepEqual(page[old], page[memberOf(family)], `world.${old} read`)
    if (!named) {
      const [field, value] = Object.keys(rules)
        .map((name) => {
          const now = byName.settings.get(fresh, family, name)
          return [name, another(ruleOf(family, name), now)] as const
        })
        .find(([, taken]) => taken !== undefined)!
      page[old] = { [field]: value }
      assert.deepEqual(byName.settings.get(world, family, field), value, `world.${old}`)
      assert.deepEqual(page[old], page[memberOf(family)], `world.${old} read back`)
      written++
    }
    assert.equal(Object.hasOwn(page, old), false, `world.${old} held as no field of its own`)
    world.dispose()
  }
  fresh.dispose()
  assert.ok(written >= 10, `${written} renamed families written on the world`)
})

test('every renamed setting written by name under its old name, in its family under its old name, reads as its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [family, rows] of givenByFamily()) {
    const world = createWorld()
    const oldFamily = OLD_FAMILY.get(family) ?? family
    for (const [old, name, value] of rows) {
      // A page's untyped call under the family's old name, which the types no longer offer.
      const page = byName.settings as unknown as {
        set(world: World, family: string, key: string, value: unknown): void
      }
      page.set(world, oldFamily, old, value)
      assert.deepEqual(byName.settings.get(world, family, name), value, `${old} read as ${name}`)
      assert.deepEqual(byName.settings.get(world, oldFamily, old), value, `${old} read back`)
    }
    world.dispose()
  }
})

test('a setting’s renamed value, given to createWorld, in its family’s object or by name, reads as its new value', (t) => {
  t.mock.method(console, 'warn', () => {})
  let read = 0
  for (const [field, values] of Object.entries(RENAMED_VALUES)) {
    const family = familyOfSetting(field)
    if (!family) continue
    const { named, world: carried } = TABLE[family as keyof FamilyTable]
    for (const [old, value] of Object.entries(values)) {
      const worlds = [createWorld(null, { [field]: old }), createWorld()]
      byName.settings.set(worlds[1]!, family, field, old)
      if (carried && !named) {
        const typed = createWorld()
        memberIn(typed)[memberOf(family)] = { [field]: old }
        worlds.push(typed)
      }
      for (const world of worlds)
        assert.equal(byName.settings.get(world, family, field), value, `${field}: ${old}`)
      for (const world of worlds) world.dispose()
      read++
    }
  }
  assert.ok(read >= 7, `${read} renamed values of settings`)
})
