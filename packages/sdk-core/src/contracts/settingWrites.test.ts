import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readingDiffers,
  resolveSettingsStamped,
  settingsRevision,
  settingsWritten,
  settingWriter,
  trackSettings,
  vectorSetting,
  type SettingRules,
} from './settingRules.ts'

test('a write of the same value moves no revision; another value, -0 for 0 and a new list do', () => {
  const rules = {
    gain: { kind: 'float', field: 'gain', default: 1, range: [-8, 8] },
    tint: vectorSetting('tint', [1, 1, 1]),
  } as unknown as SettingRules
  const mine = trackSettings({} as Record<string, unknown>)
  const write = settingWriter(rules, mine as never) as (field: string, value: unknown) => void
  const moves = (field: string, value: unknown) => {
    const revision = settingsRevision(mine)
    write(field, value)
    return settingsRevision(mine) !== revision
  }
  assert.equal(moves('gain', 0), true, 'a first value')
  assert.equal(moves('gain', 0), false)
  assert.equal(moves('gain', -0), true, '-0 is not 0')
  assert.equal(moves('gain', -0), false)
  assert.equal(moves('gain', 2), true)
  assert.equal(moves('tint', [1, 2, 3]), true, 'a first list')
  assert.equal(moves('tint', [1, 2, 3]), false, 'a new list of the same')
  assert.equal(moves('tint', [1, 2, 4]), true)
})

test('readingDiffers compares a stamped reading once until a write comes, a plain one every time', () => {
  const rules = {
    gain: { kind: 'float', field: 'gain', default: 1, range: [0, 8] },
  } as unknown as SettingRules
  const mine = trackSettings({ gain: 2 } as Record<string, unknown>)
  const now = {} as Record<string, unknown>
  resolveSettingsStamped(rules, mine as never, now as never)
  let reads = 0
  const used = {
    get gain() {
      reads++
      return 2
    },
  }
  const differ = (settings: unknown) => readingDiffers(rules, used as never, settings as never)
  assert.equal(differ(now), false)
  assert.equal(reads, 1)
  assert.equal(differ(now), false)
  assert.equal(reads, 1, 'the two readings agreed and no write came')
  settingsWritten(mine)
  assert.equal(differ(now), false, 'a stamp no longer current: compared')
  assert.equal(reads, 2)
  resolveSettingsStamped(rules, mine as never, now as never)
  assert.equal(differ(now), false)
  assert.equal(differ(now), false)
  assert.equal(reads, 3, 'read again, agreed once more')
  assert.equal(differ({ gain: 2 }), false)
  assert.equal(reads, 4, 'a plain reading is always compared')
  assert.equal(differ({ gain: 2 }), false)
  assert.equal(reads, 5)
  assert.equal(differ({ gain: 3 }), true)
})

test('readingDiffers follows a used reading rewritten from views of two contexts drawn in turn, no write between', () => {
  const rules = {
    gain: { kind: 'float', field: 'gain', default: 1, range: [0, 8] },
  } as unknown as SettingRules
  const world = trackSettings({ gain: 2 } as Record<string, unknown>),
    view = trackSettings({ gain: 3 } as Record<string, unknown>)
  const now = {} as Record<string, unknown>,
    used = { gain: 0 }
  // What a pass shared by two views does each image: its `used` rewritten from the reading it was
  // told differs, as the tone table and the finishing do.
  const draw = (context: object) => {
    resolveSettingsStamped(rules, context as never, now as never)
    const differs = readingDiffers(rules, used as never, now as never)
    if (differs) Object.assign(used, now)
    return differs
  }
  assert.equal(draw(world), true, 'nothing drawn yet')
  assert.equal(draw(world), false, 'agreed with the world’s')
  for (let image = 0; image < 3; image++) {
    assert.equal(draw(view), true, 'a view of its own reads another gain')
    assert.equal(used.gain, 3)
    assert.equal(draw(world), true, 'the world’s again: the table holds the view’s')
    assert.equal(used.gain, 2)
  }
  assert.equal(draw(world), false)
})
