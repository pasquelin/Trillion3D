// What a ragdoll hands a page of its own (`ragdollFrozen.ts`): a copy, frozen whole. A vector the
// asset's check takes as any list of numbers — a typed array among them — comes back a list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frozenCopy } from './ragdollFrozen.ts'

test('a typed array in what is copied comes back a frozen list of its values, apart from the one given', () => {
  const center = new Float32Array([0, 0.25, -0.5])
  const copy = frozenCopy({ parts: [{ center }] })
  const [part] = copy.parts
  assert.ok(Array.isArray(part.center), 'a list')
  assert.deepEqual(part.center, [0, 0.25, -0.5])
  assert.ok(Object.isFrozen(copy.parts) && Object.isFrozen(part) && Object.isFrozen(part.center))
  center[1] = 9
  assert.equal(part.center[1], 0.25, 'the array given changes it not')
})
