import assert from 'node:assert/strict'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { MovedNodes } from './nodeMarks.ts'

/** `actual` holds `expected`, the same objects in the same order, told by identity: a failing compare
 *  of scene nodes prints no graph, each of which reaches the whole tree. */
export function sameNodes(
  actual: Iterable<unknown> | MovedNodes,
  expected: readonly unknown[],
  what = 'the nodes',
) {
  const held = 'list' in actual ? heldNodes(actual) : [...actual]
  assert.equal(held.length, expected.length, `${what}: how many`)
  held.forEach((node, k) => assert.ok(node === expected[k], `${what}: at ${k}`))
}

/** The nodes `marks` hold, in the order first added. */
export const heldNodes = (marks: MovedNodes) => marks.list.slice(0, marks.count) as Object3D[]
