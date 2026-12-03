// The order assertion shared by the tests that read a source file for the order of its calls.
import assert from 'node:assert/strict'

/** Asserts every call is found in the source (`order` holds their indexes) and in the listed order. */
export function assertCalledInOrder(order: number[]): void {
  assert.ok(
    order.every((at) => at >= 0),
    `each is called: ${order}`,
  )
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'in this order',
  )
}
