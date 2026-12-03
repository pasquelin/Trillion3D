// A context's reader (`contextReader`): of a tracked context, every setting of its rules read once
// a write into a map of its own — the context holds thousands, a dictionary to V8 — and a write
// read at the next reading; of a context not tracked, the setting read where it is. The record a
// reading writes in place (`settingsRecord`) keeps fast properties.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dictionaries, saturateEmptyShape } from '../../../math/src/fastProperties.fixture.ts'
import { collectUntil } from '../runtime/collect.fixture.ts'
import {
  contextReader,
  numberSetting,
  flagSetting,
  resolveSettingsInto,
  settingsRecord,
  settingWriter,
  trackSettings,
  type SettingOptions,
} from './settingRules.ts'

const RULES = {
  near: numberSetting('near', 1, [0, 10]),
  far: numberSetting('far', 5, [0, 100]),
  lit: flagSetting('lit', true),
} as const

/** A context of `held` whose every read of a field is counted in `reads`. */
function counted(held: SettingOptions<typeof RULES>) {
  const reads: string[] = []
  const context = new Proxy(held, {
    get: (target, key) => (typeof key === 'string' && reads.push(key), Reflect.get(target, key)),
  })
  return { context, reads }
}

test('a tracked context is read once a write, every reading after it from the reader’s own map', () => {
  const { context, reads } = counted({ far: 7 })
  trackSettings(context)
  const read = contextReader(RULES)
  const runtime = { context }
  assert.equal(read(runtime, 'far'), 7)
  const first = reads.length
  assert.ok(first >= 3, 'its rules read whole')
  assert.equal(read(runtime, 'near'), 1)
  assert.equal(read(runtime, 'lit'), true)
  assert.equal(read(runtime, 'far'), 7)
  assert.equal(reads.length, first, 'no other reading of the context')
  settingWriter(RULES, context)('far', 9)
  assert.equal(read(runtime, 'far'), 9, 'a write read at the next reading')
})

test('the record a reading writes keeps fast properties, past the members V8 adds one by one', () => {
  saturateEmptyShape()
  const many = Object.fromEntries(
    Array.from({ length: 60 }, (_, k) => [`f${k}`, numberSetting(`f${k}`, k, [0, 100])]),
  )
  const record = resolveSettingsInto(many, { f3: 7 }, settingsRecord(many))
  assert.deepEqual(dictionaries({ record }), [])
  assert.equal(record.f3, 7)
  assert.equal(record.f59, 59)
})

test('a context not tracked is read where it is, each reading', () => {
  const held = { near: 2 }
  const { context, reads } = counted(held)
  const read = contextReader(RULES)
  assert.equal(read({ context }, 'near'), 2)
  held.near = 3
  assert.equal(read({ context }, 'near'), 3, 'a write by any means read')
  assert.deepEqual(reads, ['near', 'near'])
})

test('a reader of two contexts reads each', () => {
  const a = trackSettings({ near: 4 }),
    b = trackSettings({ near: 6 })
  const read = contextReader(RULES)
  assert.equal(read({ context: a }, 'near'), 4)
  assert.equal(read({ context: b }, 'near'), 6)
  assert.equal(read({ context: a }, 'near'), 4)
})

test("a context the reader read last is not kept by it: a closed session's goes, its values with it", async () => {
  const read = contextReader(RULES)
  const gone = (() => {
    const context = trackSettings({ near: 4 })
    assert.equal(read({ context }, 'near'), 4)
    return new WeakRef(context)
  })()
  assert.ok(await collectUntil(() => !gone.deref()), 'its context let go')
})
