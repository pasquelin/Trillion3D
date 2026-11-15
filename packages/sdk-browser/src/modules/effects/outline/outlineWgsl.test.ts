// The outline's programs: the scan reads the selection's mask within its rectangle alone, each
// pixel nothing, the selection the scene hides, or the selection it shows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OUTLINE_WGSL } from './outlineWgsl.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { SELECTION_HIDDEN } from '../../../visibility/passes/selectionMaskWgsl.ts'

test('the outline reads the mask within its rectangle alone: covered, and shown or hidden', () => {
  const held = new Map([
    ['2,3', 1],
    ['5,4', SELECTION_HIDDEN],
  ])
  const { maskAt } = shaderRun<{ maskAt: (pixel: number[]) => number[] }>(
    OUTLINE_WGSL,
    ['maskAt'],
    {
      outline: { origin: [10, 20], extent: [8, 6] },
      mask: { load: ([x, y]: number[]) => [held.get(`${x},${y}`) ?? 0, 0, 0, 0] },
    },
  )
  assert.deepEqual([...maskAt([12, 23])], [1, 1], 'the mask’s texel (2, 3): covered, shown')
  assert.deepEqual([...maskAt([15, 24])], [1, 0], 'covered, the scene hides it')
  assert.deepEqual([...maskAt([13, 23])], [0, 0])
  assert.deepEqual([...maskAt([9, 23])], [0, 0], 'left of the rectangle')
  assert.deepEqual([...maskAt([12, 26])], [0, 0], 'below it')
})
