// The double's cut takes a group of one table at each of its bindings (`DAG_SLOT`), and, in the cut
// of a session that draws copies, the placements' records beside (`DAG_COPIES_BINDING`): a table
// missing, one more or one bound twice is refused, as a device refuses a group that does not match
// its layout.
import test from 'node:test'
import assert from 'node:assert/strict'
import { simulateComputeDispatch } from './fakeCompute.ts'
import { DAG_SLOT } from './fakeDag.ts'
import { DAG_COPIES_BINDING } from '../../../packages/sdk-browser/src/geometry/dag/shader/bindings.ts'

const REFUSED = /dag selection bind group requires its \d+ tables/

/** The cut's dispatch over a group of `bindings`, each bound to a buffer of no word. */
const dispatch = (bindings: readonly number[]) =>
  simulateComputeDispatch({ entryPoint: 'dagWanted' }, {
    entries: bindings.map((binding) => ({ binding, resource: { buffer: {} } })),
  } as never)

test('a group of the cut binds its tables, the copies’ records alone beside', () => {
  const slots = Object.values(DAG_SLOT)
  assert.throws(() => dispatch(slots.slice(1)), REFUSED, 'a table missing')
  assert.throws(() => dispatch([...slots, 99]), REFUSED, 'a binding of no table')
  assert.throws(() => dispatch([...slots, slots[0]!]), REFUSED, 'a table bound twice')
  for (const bindings of [slots, [...slots, DAG_COPIES_BINDING]])
    assert.doesNotThrow(() => {
      try {
        dispatch(bindings)
      } catch (error) {
        // Past the check, the double reads the tables, which these buffers hold none of.
        if (REFUSED.test(String(error))) throw error
      }
    }, 'the cut’s group, or the copies’ variant’s')
})
