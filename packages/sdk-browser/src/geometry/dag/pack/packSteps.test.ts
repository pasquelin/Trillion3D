// A packing planned in steps between the frames (`packPlan`): none reads more than a bounded part of
// the roots, whatever the world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { openCapacity, packPlan } from './packCapacity.ts'

test('no step of a packing’s plan reads the whole world', () => {
  const field = placementField(60, 50),
    read = new Set<string>()
  const roots = new Proxy(field, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) read.add(key)
      return Reflect.get(target, key) as unknown
    },
  })
  const steps = packPlan(roots, openCapacity(field))
  let [most, all] = [0, 0]
  for (;;) {
    read.clear()
    const step = steps.next()
    most = Math.max(most, read.size)
    all += read.size
    if (!step.done) continue
    assert.equal(step.value.tree!.count, field.length, 'every root in the tree')
    break
  }
  assert.ok(all >= field.length * 3, `${all} reads: its counts, its tree`)
  assert.ok(most <= 1024, `${most} roots of ${field.length} in one step`)
})
