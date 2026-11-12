// The catalogue of a ragdoll's behaviours holds true names only (`ragdollBehaviours.ts`): every
// reflex, shot reaction, act, tuning group and event a row cites exists, every one the engine has
// is cited by a row, and each closed list holds what the rows use and nothing more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_ACT_NAMES, RAGDOLL_ACTS, type RagdollActSpec } from './ragdollActs.ts'
import {
  RAGDOLL_BEHAVIOURS,
  RAGDOLL_CALLS,
  RAGDOLL_FAMILIES,
  RAGDOLL_NEEDS,
  RAGDOLL_SETTINGS,
  RAGDOLL_STARTS,
  RAGDOLL_STATES,
  RAGDOLL_STIMULI,
  RAGDOLL_TRIGGERS,
  ragdollBehaviour,
  type RagdollBehaviour,
} from './ragdollBehaviours.ts'
import { RAGDOLL_EVENTS, RAGDOLL_REFLEXES, RAGDOLL_SHOT } from './ragdollSpec.ts'
import { RAGDOLL_TUNING, type RagdollTuningSpec } from './ragdollTuning.ts'

const rows: readonly RagdollBehaviour[] = RAGDOLL_BEHAVIOURS
/** What the rows use of `pick`, sorted. */
const used = (pick: (row: RagdollBehaviour) => readonly string[]) =>
  [...new Set(rows.flatMap(pick))].sort()
const sorted = (list: readonly string[]) => [...list].sort()

test('each row has its own id, one sentence, and a time to end by', () => {
  const ids = rows.map((row) => row.id)
  assert.deepEqual(
    ids.filter((id, at) => ids.indexOf(id) !== at),
    [],
    'no id twice',
  )
  for (const row of rows) {
    assert.match(row.id, /^[a-z][A-Za-z]*$/, `${row.id}: a camel-case name`)
    assert.match(row.summary, /^[A-Z][^.]*\.$/, `${row.id}: one sentence (${row.summary})`)
    assert.ok(row.within > 0 && row.within <= 20, `${row.id}: ends within ${row.within} s`)
    assert.equal(ragdollBehaviour(row.id), row)
  }
  assert.throws(() => ragdollBehaviour('levitate'), RangeError)
})

test('every reflex, shot reaction, tuning group and event the engine has is a row’s, and a row cites no other', () => {
  const triggers = (kind: string) =>
    used((row) => {
      const { trigger } = row
      return trigger.kind === kind && 'key' in trigger ? [trigger.key] : []
    })
  assert.deepEqual(triggers('reflex'), sorted(Object.keys(RAGDOLL_REFLEXES)))
  assert.deepEqual(triggers('shot'), sorted([...Object.keys(RAGDOLL_SHOT), 'arms']))
  assert.deepEqual(
    used((row) => row.tuning),
    sorted(Object.keys(RAGDOLL_TUNING)),
  )
  assert.deepEqual(
    used((row) => row.events),
    sorted(RAGDOLL_EVENTS),
  )
  for (const row of rows)
    for (const reflex of Object.keys(row.reflexes))
      assert.ok(reflex in RAGDOLL_REFLEXES, `${row.id}: ${reflex} is a reflex`)
})

test('every act the engine has is a row’s, its number a param of the row within the act’s bounds, and what a row is about is in its scene', () => {
  assert.deepEqual(
    used((row) => (row.trigger.kind === 'act' ? [row.trigger.act] : [])),
    sorted(RAGDOLL_ACT_NAMES),
  )
  for (const row of rows) {
    const { trigger } = row
    const kinds = row.needs.map((need) => need.kind)
    assert.equal(row.from === 'falling', kinds.includes('drop'), `${row.id}: a fall has its drop`)
    if (trigger.kind === 'tuning') {
      // A value none by default — a behaviour no body has until it is asked — is the row's own
      // to show by.
      const group = Object.entries<RagdollTuningSpec>(RAGDOLL_TUNING[trigger.group]).map(
        ([name, spec]) => [
          name,
          spec.default ? spec : { ...spec, default: row.params[name].default },
        ],
      )
      assert.deepEqual(row.params, Object.fromEntries(group), `${row.id}: its group's values`)
      assert.ok(row.tuning.includes(trigger.group), `${row.id}: cites the group it sets`)
    }
    if (trigger.kind !== 'act') continue
    const act: RagdollActSpec = RAGDOLL_ACTS[trigger.act]
    assert.equal(trigger.value !== undefined, act.value !== undefined, `${row.id}: its number`)
    assert.equal(!!trigger.object, kinds.includes('object'), `${row.id}: its object`)
    assert.ok('weight' in row.params, `${row.id}: its weight`)
    if (!trigger.value) continue
    const param = row.params[trigger.value]
    assert.ok(param && 'minimum' in param, `${row.id}: ${trigger.value} is a number of its params`)
    assert.deepEqual(
      [param.minimum, param.maximum, param.unit],
      [act.value!.minimum, act.value!.maximum, act.value!.unit],
      `${row.id}.${trigger.value}: the act's bounds and unit`,
    )
  }
})

test('each closed list holds what the rows use, and nothing a row does not', () => {
  const calls = used((row) => (row.trigger.kind === 'call' ? [row.trigger.method] : []))
  const settings = used((row) => (row.trigger.kind === 'setting' ? [row.trigger.path] : []))
  assert.deepEqual(calls, sorted(RAGDOLL_CALLS))
  assert.deepEqual(settings, sorted(RAGDOLL_SETTINGS))
  assert.deepEqual(
    used((row) => [row.trigger.kind]),
    sorted(RAGDOLL_TRIGGERS),
  )
  assert.deepEqual(
    used((row) => [row.family]),
    sorted(RAGDOLL_FAMILIES),
  )
  assert.deepEqual(
    used((row) => [row.from]),
    sorted(RAGDOLL_STARTS),
  )
  assert.deepEqual(
    used((row) => row.needs.map((need) => need.kind)),
    sorted(RAGDOLL_NEEDS),
  )
  assert.deepEqual(
    used((row) => [row.stimulus.kind]),
    sorted(RAGDOLL_STIMULI),
  )
  for (const row of rows)
    assert.ok((RAGDOLL_STATES as readonly string[]).includes(row.ends), `${row.id}: ${row.ends}`)
})

test('a param’s default is within its bounds or one of its options', () => {
  for (const row of rows)
    for (const [name, param] of Object.entries(row.params)) {
      const where = `${row.id}.${name}`
      if ('options' in param) assert.ok(param.options.includes(param.default), where)
      else if ('minimum' in param)
        assert.ok(param.default >= param.minimum && param.default <= param.maximum, where)
      else assert.equal(param.unit, 'heights', where)
    }
})
