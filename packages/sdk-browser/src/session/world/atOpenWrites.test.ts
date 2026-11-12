// A setting decided when the world opens (`atOpen`) is never written after it in silence. Every rule so marked, of every family of the
// table — read from the rules, so that a switch marked tomorrow is in this test —, written once the world holds a session, is refused by
// name, said once, its value left as it was, nothing reaching the session; written with the value it holds, nothing is said; written
// before any session, it is the page's, which the session opens with. The one the session follows in part (`shadowVirtualEnable`) is
// applied, the part that keeps the open's verdict said once by the session's writer. The session's own setters (`familyWriters`)
// refuse the same way. Each such
// rule's meaning says it is decided when the world opens, and no other rule's meaning claims a read at the open.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeasuredWorld } from '../explorer.ts'
import {
  decidedAtOpen,
  flagSetting,
  readAtOpen,
  rulesOf,
  settingFits,
  type SettingRule,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  memberOf,
  setterOf,
  SETTING_FAMILIES,
  type FamilyRules,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { settingRuleProperties } from '../../../../sdk-core/src/llm/settingProperties.ts'
import { familyWriters } from '../../api/familyWriters.ts'
import { worldSwitches } from './switches.ts'

const FAMILIES = SETTING_FAMILIES as unknown as Readonly<Record<string, { rules: FamilyRules }>>

/** Every rule decided when the world opens, wholly (`true`) or in part (the words of that part), with its family: the table's own list. */
const DECIDED = Object.entries(FAMILIES).flatMap(([name, { rules }]) =>
  Object.entries(rules).flatMap(([field, rule]) => {
    const decided = decidedAtOpen(rule)
    return decided ? [{ name, field, rule, decided }] : []
  }),
)

/** A value `rule` takes that is not its default. */
function another(rule: SettingRule): unknown {
  if (rule.kind === 'flag') return !rule.default
  if (rule.kind === 'choice') return rule.choices.find((name) => name !== rule.default)
  if (rule.kind === 'int' || rule.kind === 'float')
    return [rule.default + 1, rule.default - 1].find((value) => settingFits(rule, value))
  return undefined
}

/** What the console was warned of while `run` ran. */
function warned(run: () => void) {
  const said: string[] = [],
    warn = console.warn
  console.warn = (text: string) => void said.push(text)
  try {
    run()
  } finally {
    console.warn = warn
  }
  return said
}

type Family = { get(field: string): unknown; set(options: Record<string, unknown>): void }

/** A world's switches whose session read the settings, open (`holds`), or which holds none, the
 *  session recording what reaches it. An opening still before its read: `worldRuntime.test.ts`. */
function world(holds: boolean) {
  const reached: string[] = []
  const explorer = new Proxy(
    {},
    { get: (_, setter) => (field: string) => void reached.push(`${String(setter)} ${field}`) },
  ) as MeasuredWorld
  const runtime = { explorer: holds ? explorer : null, settingsRead: holds, invalidate() {} }
  const switches = worldSwitches({}, () => runtime, { last: null })
  return { families: switches.families as unknown as Record<string, Family>, reached }
}

test('the table marks the project switches the sessions read once as they open', () => {
  const fields = DECIDED.map(({ field }) => field)
  for (const field of [
    'cutClipPlane',
    'localFogVolumeSupport',
    'shadowTranslucentQuality',
    'shadowTranslucentLocalLights',
    'translucentRectLights',
    'shadowVirtualEnable',
    'reflectionStatistics',
    'cloudShadowOnTranslucent',
    'singleLayerWaterShadersSupportDistanceFieldShadow',
    'singleLayerWaterShadersSupportVsmFiltering',
  ])
    assert.ok(fields.includes(field), `${field} is decided when the world opens`)
})

for (const { name, field, rule, decided } of DECIDED)
  test(`world.${memberOf(name)}.${field} written once the world holds a session: ${decided === true ? 'refused by name, the value left' : 'applied, its part said by the session'}; never silent`, () => {
    const { families, reached } = world(true),
      family = families[name]!
    const before = family.get(field),
      value = another(rule)
    assert.notEqual(value, undefined, 'a value besides the default')
    assert.deepEqual(
      warned(() => family.set({ [field]: before })),
      [],
      'the value it holds, first: nothing to say',
    )
    const place = `world.${memberOf(name)}.${field}`,
      opened = reached.length
    const said = warned(() => family.set({ [field]: value }))
    const passed = reached.slice(opened).filter((write) => write.endsWith(` ${field}`))
    if (decided === true) {
      assert.deepEqual(said, [
        `[trillion3d] ${place}: decided when the world opens; the write is refused, the value stays ${String(before)}`,
      ])
      assert.equal(family.get(field), before, 'reading it back tells the truth')
      assert.deepEqual(passed, [], 'nothing reaches the session')
    } else {
      // The session's writer applies it and says the part (the session's setters' test below): one warning, not two.
      assert.deepEqual(said, [], 'the world passes it on')
      assert.equal(family.get(field), value, 'applied')
      assert.equal(passed.length, 1, 'written into the session')
    }
    assert.deepEqual(
      warned(() => family.set({ [field]: value })),
      [],
      'said once',
    )
    assert.deepEqual(
      warned(() => family.set({ [field]: family.get(field) })),
      [],
      'the value it holds: nothing to say',
    )
  })

test('a switch decided when the world opens, written before any session, is the page’s: applied, nothing said', () => {
  const { families } = world(false)
  for (const { name, field, rule } of DECIDED) {
    const value = another(rule)
    assert.deepEqual(
      warned(() => families[name]!.set({ [field]: value })),
      [],
      field,
    )
    assert.equal(families[name]!.get(field), value, field)
  }
})

test("the session's own setters refuse the same way: by the field's name, once, the value left; the one followed in part applied", () => {
  for (const { name, field, rule, decided } of DECIDED) {
    const context: Record<string, unknown> = {}
    const writers = familyWriters(context as never, () => {}) as Record<
      string,
      (field: string, value: unknown) => void
    >
    const write = writers[setterOf(name)]!
    const said = warned(() => {
      write(field, another(rule))
      write(field, another(rule))
    })
    assert.equal(said.length, 1, `${field}: said once`)
    if (decided === true) {
      assert.match(said[0]!, new RegExp(`^\\[trillion3d\\] ${field}: decided when the world opens`))
      assert.equal(context[field], undefined, `${field}: the value left`)
    } else {
      assert.equal(
        said[0],
        `[trillion3d] ${field}: applied, but ${decided} keep the verdict the world opened with`,
      )
      assert.equal(context[field], another(rule), `${field}: applied`)
    }
  }
})

test('a value read as the world opens is read of a rule so marked alone', () => {
  const rules = rulesOf({ plain: flagSetting('plain', false) })
  assert.throws(() => readAtOpen(rules, {}, 'plain'), /plain is read as the world opens/)
})

test('the meaning of each switch decided when the world opens says so, and no other claims a read at the open', () => {
  const properties = settingRuleProperties() as Record<string, { description?: string }>
  const decided = new Set(DECIDED.map(({ field }) => field))
  for (const field of decided)
    // A sentence of its own begins with a capital: "Decided when the world opens: …".
    assert.match(properties[field]?.description ?? '', /decided when the world opens/i, field)
  for (const [field, { description = '' }] of Object.entries(properties))
    if (!decided.has(field))
      assert.doesNotMatch(
        description,
        /read (once )?when the session opens|changing it later changes nothing/i,
        `${field} claims a read at the open but its rule is not atOpen`,
      )
})
