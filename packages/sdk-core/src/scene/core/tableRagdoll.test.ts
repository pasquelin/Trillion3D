import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSceneTables } from './tableContracts.ts'
import { hasCode, tables } from './tableContracts.fixture.ts'

/** A calf's joint as the compiler writes it, `change` on it. */
const joint = (change: Record<string, unknown> = {}) => ({
  ...{ position: [0, 0, 0], twistAxis: [1, 0, 0], planeAxis: [0, 0, 1] },
  ...{ normalHalfCone: 0, planeHalfCone: 1.2217305, twistMin: -0.08726646, twistMax: 0.08726646 },
  ...change,
})

/** A part as the compiler writes it: `bone` under part `parent`, a calf by default. */
const part = (bone: number, parent: number, change: Record<string, unknown> = {}) => ({
  ...{
    bone,
    parent,
    role: 'calf',
    side: -1,
    center: [0.2, 0, 0],
    rotation: [0, 0, -0.7071068, 0.7071068],
  },
  ...{ radius: 0.055, halfHeight: 0.17, mass: 3.4 },
  joint: joint(),
  ...change,
})

/** Two parts: a pelvis, a calf under it whose joint is a calf's with `change` on it. */
const ragdoll = (change: Record<string, unknown> = {}) => ({
  parts: [part(1, -1, { role: 'pelvis', side: 0 }), part(4, 0, { joint: joint(change) })],
})

test('tables of this version carry the ragdoll fitted to the skin, read whole and frozen', () => {
  const read = assertSceneTables({ ...tables(), ragdoll: ragdoll() }).ragdoll
  assert.deepEqual(read, ragdoll())
  assert.ok(read && Object.isFrozen(read) && Object.isFrozen(read.parts[1].joint.twistAxis))
  assert.equal(assertSceneTables(tables()).ragdoll, null, 'a model with no skin')
})

test('every field the tables carry of a part and its joint is read, by its name and equal', () => {
  // Those the compiler always writes, and a bone's name and a swing cone's middle, which it
  // writes where they are.
  const whole = {
    parts: [
      part(1, -1, {
        ...{ role: 'pelvis', side: 0, boneName: 'pelvis' },
        joint: joint({ planeCentre: 0.3, normalCentre: -0.1 }),
      }),
      part(4, 0, { boneName: 'calf', joint: joint({ planeCentre: 1.2, normalCentre: 0.2 }) }),
    ],
  }
  assert.deepEqual(assertSceneTables({ ...tables(), ragdoll: whole }).ragdoll, whole)
})

test("a joint's swing cone's middle is read as the tables write it, none where they write none", () => {
  // The compiler leaves out a middle of 0, each turn on its own: no key where none is written —
  // the strict comparison refuses a key the written row lacks, even one read `undefined`.
  const lone = ragdoll({ planeCentre: 1 })
  assert.deepEqual(assertSceneTables({ ...tables(), ragdoll: lone }).ragdoll, lone)
})

test("a swing cone's middle that is not the contract's is refused, naming its part and turn", () => {
  const refused = (key: string, change: Record<string, unknown>) =>
    assert.throws(
      () => assertSceneTables({ ...tables(), ragdoll: ragdoll(change) }),
      hasCode('INVALID_SCENE_TABLES', `part 1: ${key}`),
      JSON.stringify(change),
    )
  // Of no number's type, or past its bound of a half turn either way.
  for (const centre of ['0.5', null, true, [0.5], 4, -4])
    for (const key of ['planeCentre', 'normalCentre']) refused(key, { [key]: centre })
  // Within its bound, a middle that turns its cone past a half turn of the rest pose.
  refused('planeCentre', { planeCentre: 2 })
  refused('normalCentre', { normalHalfCone: 1, normalCentre: -2.5 })
})

test('each part names its bone, as its source does: one it leaves unnamed is bound by its rank', () => {
  const named = {
    parts: [part(1, -1, { role: 'pelvis', side: 0, boneName: 'pelvis' }), part(4, 0)],
  }
  const read = assertSceneTables({ ...tables(), ragdoll: named }).ragdoll!
  assert.deepEqual(read, named)
  assert.ok(!('boneName' in read.parts[1]), 'no name read where none was written')
  for (const boneName of ['', null, 7])
    assert.throws(
      () => assertSceneTables({ ...tables(), ragdoll: { parts: [part(1, -1, { boneName })] } }),
      hasCode('INVALID_SCENE_TABLES', 'ragdoll'),
      String(boneName),
    )
})

test('tables written before the ragdoll read none; tables of this version always name it', () => {
  for (const version of [9, 10]) {
    const { ragdoll: _none, ...older } = tables()
    assert.equal(assertSceneTables({ ...older, version }).ragdoll, null, `version ${version}`)
    // A field an older compiler never wrote is never read.
    assert.equal(assertSceneTables({ ...tables(), version, ragdoll: 7 }).ragdoll, null)
  }
  // Tables 11, written before a clip's events, name it as these do.
  const read = assertSceneTables({ ...tables(), version: 11, ragdoll: ragdoll() }).ragdoll
  assert.deepEqual(read, ragdoll(), 'version 11')
  const { ragdoll: _gone, ...unnamed } = tables()
  for (const version of [11, 12])
    assert.throws(() => assertSceneTables({ ...unnamed, version }), hasCode('INVALID_SCENE_TABLES'))
})

test('a ragdoll that is not the contract is refused by what is wrong', () => {
  const broken = [
    { parts: [] },
    { parts: [part(1, 0)] },
    { parts: [part(1, -1), part(2, 1)] },
    { parts: [part(1, -1), part(2, -1)] },
    { parts: [part(1.5, -1)] },
    // A fin: a role no table holds.
    { parts: [part(1, -1, { role: 'fin' })] },
    { parts: [part(1, -1, { side: 2 })] },
    { parts: [part(1, -1, { radius: 0 })] },
    { parts: [part(1, -1, { mass: -1 })] },
    { parts: [part(1, -1, { center: [0, 0] })] },
    { parts: [part(1, -1, { rotation: [0, 0, 0, Number.NaN] })] },
    { parts: [part(1, -1, { joint: joint({ twistMin: 1, twistMax: 0 }) })] },
    { parts: [part(1, -1, { joint: joint({ planeHalfCone: -1 }) })] },
  ]
  for (const ragdoll of broken)
    assert.throws(
      () => assertSceneTables({ ...tables(), ragdoll }),
      hasCode('INVALID_SCENE_TABLES', 'ragdoll'),
      JSON.stringify(ragdoll),
    )
})
