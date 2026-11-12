// A staging's values (`RAGDOLL_STAGING`): each at its default within its bounds, in the body's own
// units or seconds; a patch sets what it names, and what the table refuses throws, naming it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STAGING, stagingValues } from './ragdollStaging.ts'

/** The units a staging's value is counted in: of time, of the body's mass, of its length. */
const UNITS = ['seconds', 'ratio', 'legs', 'heights']

test("a staging's values are each its default, within its bounds, in seconds or the body's own units", () => {
  const values = stagingValues() as unknown as Record<string, Record<string, number>>
  for (const [group, specs] of Object.entries(RAGDOLL_STAGING))
    for (const [name, spec] of Object.entries(specs)) {
      const what = `${group}.${name}`
      assert.equal(values[group][name], spec.default, what)
      assert.ok(
        spec.minimum <= spec.default && spec.default <= spec.maximum,
        `${what} within its bounds`,
      )
      assert.ok(UNITS.includes(spec.unit), `${what} in ${spec.unit}`)
    }
})

test('a patch sets the values it names, the others at their defaults; a group, a name or a value the table refuses throws', () => {
  const values = stagingValues({ wait: { settle: 1 }, ground: { span: 5 } })
  assert.equal(values.wait.settle, 1)
  assert.equal(values.ground.span, 5)
  assert.equal(values.wait.lie, RAGDOLL_STAGING.wait.lie.default)
  assert.equal(values.car.thigh, RAGDOLL_STAGING.car.thigh.default)
  assert.throws(() => stagingValues({ wait: { settle: 11 } }), /wait\.settle/)
  assert.throws(() => stagingValues({ wait: { settle: Number.NaN } }), RangeError)
  assert.throws(() => stagingValues({ nowhere: {} } as never), /no group 'nowhere'/)
  assert.throws(() => stagingValues({ wait: { never: 1 } } as never), /no 'never'/)
})
