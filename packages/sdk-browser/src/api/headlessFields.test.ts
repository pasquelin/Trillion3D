// What a test writes of a headless world is what the world holds: its physics as `createWorld`'s
// options made it, then every live field written by name and typed; every setting of every family,
// given at creation, written by name and written typed, read back as the world resolves it; and the
// page's layer over the quality preset's — a group given back to the preset clears what the page
// wrote of it, a level of its own writes over it. `fields()` takes the world as any other.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { settingFits, type SettingRule } from '../../../sdk-core/src/contracts/settingRules.ts'
import { GRAVITY_PRESETS } from '../../../sdk-core/src/physics/options.ts'
import { QUALITY_GROUPS } from '../../../sdk-core/src/runtime/renderSettings.ts'
import {
  memberOf,
  SETTING_FAMILIES,
  type FamilyTable,
} from '../../../sdk-core/src/runtime/settingFamilies.ts'
import { PLACED_IN } from '../../../sdk-core/src/world/fields/placedOption.ts'
import type { World } from '../session/world/world.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { headless, type Headless } from './headlessFamily.ts'

let byName: Fields, createWorld: Headless['createWorld']
before(async () => {
  byName = await fields()
  createWorld = (await headless()).createWorld
})

/** A value `rule` takes other than `now`: the other switch, another name, numbers moved within
 *  their range — the first candidate the rule's own check takes. */
function another(rule: SettingRule, now: unknown): unknown {
  if (rule.kind === 'flag') return !now
  if (rule.kind === 'choice') return rule.choices.find((name) => name !== now)
  if (rule.kind === 'text') return now === 'headless' ? 'a world' : 'headless'
  if (rule.kind === 'vector') {
    const [low, high] = rule.range ?? [-1, 2]
    return (now as number[]).map((n) => (n === (low + high) / 2 ? low : (low + high) / 2))
  }
  const at = now as number,
    [low, high] = rule.range
  const near = [at + 1, at - 1, at * 2, at / 2, 1, 0.5, 2, 0, low, high, (low + high) / 2]
  return near.find((n) => n !== at && settingFits(rule, n))
}

/** `world`, its members named as a page's code names them. */
const memberIn = (world: World) => world as unknown as Record<string, Record<string, unknown>>

test('a headless world holds the physics createWorld’s options made it with, and its live fields written by name and typed', () => {
  const world = createWorld(null, {
    physics: { step: 1 / 120, gravity: 'moon', simulationRange: 80, budget: { bodies: 512 } },
  })
  const read = () =>
    (['enabled', 'paused', 'timeScale', 'simulationRange'] as const).map((field) =>
      byName.physics.get(world, field),
    )
  assert.deepEqual(read(), [true, false, 1, 80], 'on, running, at its range')
  assert.equal(world.physics.gravity.y, -GRAVITY_PRESETS.moon)
  assert.equal(world.budget.physics.bodies, 512)
  for (const [field, named, typed] of [
    ['enabled', false, true],
    ['paused', true, false],
  ] as const) {
    byName.physics.set(world, field, named)
    assert.equal(world.physics[field], named, `${field} by name, read typed`)
    world.physics[field] = typed
    assert.equal(byName.physics.get(world, field), typed, `${field} typed, read by name`)
  }
  byName.physics.set(world, 'timeScale', 0.25)
  assert.equal(world.physics.timeScale, 0.25)
  world.physics.timeScale = 2
  assert.equal(byName.physics.get(world, 'timeScale'), 2)
  byName.physics.set(world, 'simulationRange', 200)
  assert.equal(world.physics.simulationRange, 200)
  world.physics.simulationRange = null
  assert.equal(byName.physics.get(world, 'simulationRange'), null, 'back to the camera’s far')
  assert.throws(() => byName.physics.set(world, 'timeScale', -1), RangeError)
  assert.throws(() => (world.physics.timeScale = -1), RangeError)
  assert.throws(() => byName.physics.set(world, String('step'), 1), /no field step/)
  assert.deepEqual(read(), [true, false, 2, null], 'nothing refused was written')
  world.dispose()
  assert.throws(() => byName.physics.set(world, 'paused', true), /World disposed/)
})

test('every setting of every family, given to createWorld, written by name and written typed, reads the same over the preset', () => {
  const typedFields: string[] = []
  const table: FamilyTable = SETTING_FAMILIES
  for (const [family, { rules, named, world: carried }] of Object.entries(table)) {
    const member = memberOf(family)
    const fresh = createWorld(),
      byNameWorld = createWorld(),
      typedWorld = createWorld()
    // A family the world carries is its member (`world.film`), the raster's each field its own
    // (`world.softwareRaster`); the geometry streaming's, read when a session opens, none.
    const typed = carried || named ? memberIn(typedWorld) : null
    assert.equal(!typed || named || member in typedWorld, true, `${family}: world.${member}`)
    const given: Record<string, unknown> = {}
    for (const [field, rule] of Object.entries(rules)) {
      const now = byName.settings.get(fresh, family, field)
      const value = another(rule, now)
      assert.notEqual(value, undefined, `${family}.${field}: a value it takes besides ${now}`)
      given[field] = value
      byName.settings.set(byNameWorld, family, field, value)
      if (named) (typed as Record<string, unknown>)[field] = value
      else if (typed) typed[member] = { [field]: value }
      const held = byName.settings.get(byNameWorld, family, field)
      assert.notDeepEqual(held, now, `${family}.${field}: written`)
      if (!typed) continue
      typedFields.push(`${family}.${field}`)
      assert.deepEqual(byName.settings.get(typedWorld, family, field), held, `${field} typed`)
      const typedRead = named ? memberIn(byNameWorld)[field] : memberIn(byNameWorld)[member]![field]
      assert.deepEqual(typedRead, held, `${family}.${field} by name, read typed`)
    }
    const made = createWorld(null, given)
    for (const field of Object.keys(rules))
      assert.deepEqual(
        byName.settings.get(made, family, field),
        byName.settings.get(byNameWorld, family, field),
        `${family}.${field}: as createWorld was given it`,
      )
    for (const field of Object.keys(rules)) byName.settings.set(byNameWorld, family, field, null)
    for (const field of Object.keys(rules))
      assert.deepEqual(
        byName.settings.get(byNameWorld, family, field),
        byName.settings.get(fresh, family, field),
        `${family}.${field}: null gives it back to the preset`,
      )
    for (const world of [fresh, byNameWorld, typedWorld, made]) world.dispose()
  }
  const all = Object.values(SETTING_FAMILIES).flatMap(({ rules }) => Object.keys(rules))
  const unread = Object.keys(SETTING_FAMILIES.streaming.rules).length
  assert.equal(typedFields.length, all.length - unread, 'typed: every field a member writes')
})

test('the settings a family holds beside its rules are written by name and through their world member', () => {
  const values: Record<string, unknown> = {
    pixelError: 3,
    temporalAntialiasing: 'low',
    bounce: false,
  }
  const placed = Object.entries(PLACED_IN).flatMap(([family, names]) =>
    names!.map((field) => [family, field] as const),
  )
  assert.deepEqual(placed.map(([, field]) => field).sort(), Object.keys(values).sort())
  for (const [family, field] of placed) {
    const named = createWorld(),
      typed = createWorld()
    byName.settings.set(named, family, field, values[field])
    memberIn(typed)[field] = values[field] as never
    assert.deepEqual(byName.settings.get(named, family, field), values[field], `${field} by name`)
    assert.deepEqual(memberIn(named)[field], values[field], `${field} read typed`)
    assert.deepEqual(byName.settings.get(typed, family, field), values[field], `${field} typed`)
    named.dispose()
    typed.dispose()
  }
})

/** A setting a level of a quality group writes, whose value at the `smooth` level is not its value
 *  at `max`: its group, family, field and the two values. */
function presetSetting(world: World) {
  const { groups, families } = world.quality.levels()
  for (const group of QUALITY_GROUPS)
    for (const [field, smooth] of Object.entries(groups[group].smooth)) {
      const family = families[field]!
      const rule = (SETTING_FAMILIES[family].rules as Record<string, SettingRule>)[field]
      if (rule && rule.kind !== 'vector' && smooth !== groups[group].max[field])
        return { group, family, field, rule, smooth, max: groups[group].max[field] }
    }
  throw new Error('no setting the smooth and max levels write apart')
}

test('the page’s settings hold over the quality preset: a group given back to the preset clears them, a level of its own writes over them', () => {
  const world = createWorld(null, { quality: { preset: 'smooth' } })
  const { group, family, field, rule, smooth, max } = presetSetting(world)
  const read = () => byName.settings.get(world, family, field)
  let page = another(rule, smooth)
  if (page === max) page = another(rule, max)
  assert.equal(read(), smooth, 'the preset createWorld was given')
  byName.settings.set(world, family, field, page)
  assert.equal(read(), page, 'the page’s, over the preset')
  world.quality.preset = 'max'
  assert.deepEqual([read(), world.quality.preset], [page, 'max'], 'a preset writes its own layer')
  world.quality.set(group, 'preset')
  assert.equal(read(), max, 'the group given back to the preset: the page’s cleared')
  memberIn(world)[memberOf(family)] = { [field]: page }
  assert.equal(read(), page)
  world.quality.set(group, 'smooth')
  assert.equal(read(), smooth, 'a level of its own writes over the page’s')
  assert.deepEqual([world.quality.preset, world.quality.get(group)], ['custom', 'smooth'])
  world.quality.set(group, 'preset')
  assert.deepEqual([read(), world.quality.preset], [max, 'max'])
  // The editor's case: the bounce, a setting of the indirect light's group no level lists.
  world.bounce = false
  world.quality.set('indirectLight', 'preset')
  assert.equal(byName.settings.get(world, 'indirectLight', 'bounce'), true, 'cleared')
  byName.settings.set(world, 'indirectLight', 'bounce', false)
  world.quality.set('indirectLight', 'max')
  assert.equal(world.bounce, true, 'the level writes over it')
  world.dispose()
})

test('the resolution a headless world is made with and given is the one it reads', () => {
  const world = createWorld(null, { quality: { resolution: { mode: 'sharp' } } })
  assert.deepEqual({ ...world.quality.resolution }, { mode: 'sharp', dynamic: false })
  world.quality.resolution = { mode: 'native', scale: 0.6, dynamic: true }
  assert.deepEqual({ ...world.quality.resolution }, { mode: 'native', scale: 0.6, dynamic: true })
  world.quality.resolution = { mode: 'fast' }
  assert.deepEqual({ ...world.quality.resolution }, { mode: 'fast', dynamic: false })
  world.dispose()
})
