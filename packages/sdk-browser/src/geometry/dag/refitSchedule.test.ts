import test from 'node:test'
import assert from 'node:assert/strict'
import { refitLevels } from './refitSchedule.ts'
import { TREE_SPAN, type PlacementTree } from './placement/placementTree.ts'

const treeOf = (levels: number) =>
  ({ levels: Array.from({ length: levels }, () => ({})) }) as unknown as PlacementTree

test('a level holds each touched node once and the parents of the level below, increasing, deepest first', () => {
  const groups = [5 * TREE_SPAN + 1, 3, 3, 5 * TREE_SPAN, 2 * TREE_SPAN + 7, 0, 3]
  const got = refitLevels(treeOf(3), groups).map(({ level, ids }) => [level, Array.from(ids)])
  assert.deepEqual(got, [
    [2, [0, 3, 2 * TREE_SPAN + 7, 5 * TREE_SPAN, 5 * TREE_SPAN + 1]],
    [1, [0, 2, 5]],
    [0, [0]],
  ])
})

test('a set of groups, one level and no group are scheduled like a list', () => {
  assert.deepEqual(
    refitLevels(treeOf(1), new Set([9, 4])).map(({ ids }) => Array.from(ids)),
    [[4, 9]],
  )
  assert.deepEqual(refitLevels(treeOf(3), []), [])
})

test('each level owns its ids: later levels do not share the buffer of the one below', () => {
  const [low, high] = refitLevels(treeOf(2), [TREE_SPAN * 4 + 1, TREE_SPAN * 4 + 2])
  assert.equal(low.ids.buffer === high.ids.buffer, false)
  assert.equal(low.ids.length * 4, low.ids.buffer.byteLength)
})

test('a large touched list stays unique and increasing at every level', () => {
  const groups = Array.from({ length: 5000 }, (_, i) => (i * 7919) % 20011)
  for (const { ids } of refitLevels(treeOf(4), groups))
    for (let i = 1; i < ids.length; i++) assert.ok(ids[i] > ids[i - 1])
})
