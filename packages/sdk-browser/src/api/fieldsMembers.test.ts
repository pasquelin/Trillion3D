// The world's clock and listener take their fields by name (`Fields.set`, `Fields.get`) through
// their own members: written and read as the typed write and read do, refused with the same
// `TypeError`, a name either takes none of refused naming the names it takes; the names are those
// the LLM kit publishes of each (`OBJECT_DEFAULTS_SCHEMA.fields`), only-read ones read alone.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../../sdk-core/src/llm/objectDefaultsSchema.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { headless, type Headless } from './headlessFamily.ts'
import { MEMBER_FIELDS } from './fieldsCode.ts'

let byName: Fields, createWorld: Headless['createWorld']
before(async () => {
  byName = await fields()
  createWorld = (await headless()).createWorld
})

/** The error `write` throws, its class and message. */
function thrown(write: () => void) {
  try {
    write()
  } catch (error) {
    return [(error as Error).constructor.name, (error as Error).message]
  }
  return ['none']
}

test('the world’s clock and listener take their fields by name as their typed members do', () => {
  const world = createWorld(null, { interactive: false })
  byName.set(world.clock, 'timeDilation', 0.25)
  assert.equal(world.clock.timeDilation, 0.25, 'by name, read typed')
  world.clock.paused = true
  assert.equal(byName.get(world.clock, 'paused'), true, 'typed, read by name')
  assert.equal(byName.get(world.clock, 'time'), world.clock.time, 'its time read only')
  byName.set(world.listener, 'volume', 0.5)
  byName.set(world.listener, 'hrtf', true)
  assert.deepEqual([world.listener.volume, byName.get(world.listener, 'hrtf')], [0.5, true])
  for (const [target, name, value] of [
    [world.clock, 'timeDilation', 21],
    [world.clock, 'paused', 1],
    [world.listener, 'volume', -1],
    [world.listener, 'paused', 'yes'],
  ] as const) {
    const typed = thrown(() => ((target as unknown as Record<string, unknown>)[name] = value))
    assert.equal(typed[0], 'TypeError', `${name}: the typed write refuses ${String(value)}`)
    assert.deepEqual(
      thrown(() => byName.set(target as never, name as never, value as never)),
      typed,
      `${name}: by name, the same refusal`,
    )
  }
  assert.throws(
    () => byName.set(world.clock as never, String('time') as never, 3 as never),
    /world\.clock.*no field time/,
  )
  assert.throws(
    () => byName.get(world.listener, String('node') as never),
    /world\.listener.*no field node/,
  )
  assert.deepEqual(
    [world.clock.timeDilation, world.listener.volume],
    [0.25, 0.5],
    'nothing refused written',
  )
  world.dispose()
})

test('the names each member takes by name are those the LLM kit publishes of it', () => {
  const types = OBJECT_DEFAULTS_SCHEMA.fields as Record<
    string,
    Record<string, { readOnly?: boolean }>
  >
  for (const { made, written, read } of MEMBER_FIELDS) {
    const published = Object.entries(types[made.name]!)
    assert.deepEqual([...read].sort(), published.map(([name]) => name).sort(), `${made.name} read`)
    assert.deepEqual(
      [...written].sort(),
      published
        .filter(([, field]) => !field.readOnly)
        .map(([name]) => name)
        .sort(),
      `${made.name} written`,
    )
  }
})
