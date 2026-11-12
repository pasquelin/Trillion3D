// The catalogue of a ragdoll's behaviours holds true names only (`ragdollBehaviours.ts`): every
// reflex, shot reaction, tuning group, event and Euphoria message a row cites exists, every one the
// engine has is cited by a row, each closed list holds what the rows use and nothing more, and the
// Euphoria messages no row answers yet are the ones named here — a row added or lost changes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EUPHORIA_MESSAGES,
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
import { RAGDOLL_TUNING } from './ragdollTuning.ts'

const rows: readonly RagdollBehaviour[] = RAGDOLL_BEHAVIOURS
/** What the rows use of `pick`, sorted. */
const used = (pick: (row: RagdollBehaviour) => readonly string[]) =>
  [...new Set(rows.flatMap(pick))].sort()
const sorted = (list: readonly string[]) => [...list].sort()

/** The Euphoria messages no row answers yet: done by a page, or not at all. */
const UNANSWERED = [
  'setStiffness',
  'setMuscleStiffness',
  'setCharacterHealth',
  'configureSelfAvoidance',
  'setCharacterCollisions',
  'setFrictionScale',
  'custom',
  'configureBalance',
  'configureBalanceReset',
  'balancerCollisionsReaction',
  'leanInDirection',
  'leanRandom',
  'leanToPosition',
  'leanTowardsObject',
  'hipsLeanInDirection',
  'hipsLeanRandom',
  'hipsLeanToPosition',
  'hipsLeanTowardsObject',
  'forceLeanInDirection',
  'forceLeanRandom',
  'forceLeanToPosition',
  'forceLeanTowardsObject',
  'braceForImpact',
  'highFall',
  'smartFall',
  'setFallingReaction',
  'rollDownStairs',
  'armsWindmill',
  'pedalLegs',
  'bodyFoetal',
  'bodyRollUp',
  'injuredOnGround',
  'upperBodyFlinch',
  'forceToBodyPart',
  'configureBullets',
  'configureBulletsExtra',
  'shotFromBehind',
  'shotRelax',
  'configureShotInjuredArm',
  'configureShotInjuredLeg',
  'pointGunExtra',
  'fireWeapon',
  'dangle',
  'carried',
  'yanked',
  'buoyancy',
  'setCharacterUnderwater',
  'electrocute',
  'onFire',
]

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

test('Euphoria has 84 messages; a row answers ones it has, and those none answers are the named ones', () => {
  assert.equal(EUPHORIA_MESSAGES.length, 84)
  assert.equal(new Set(EUPHORIA_MESSAGES).size, 84, 'each once')
  const answered = new Set<string>(rows.flatMap((row) => row.euphoria))
  for (const message of answered)
    assert.ok((EUPHORIA_MESSAGES as readonly string[]).includes(message), `${message} is one`)
  assert.deepEqual(
    EUPHORIA_MESSAGES.filter((message) => !answered.has(message)),
    UNANSWERED,
  )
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
