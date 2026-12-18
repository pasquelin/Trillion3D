// Which of the visible law's objects lie in a merged cell (#1618, `cells.ts`): those sharing a cell
// of their group's grid with another, laid by the engine's own functions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mergedIds } from './cells.ts'
import { visibleScene, type SceneBox, type Vec3 } from './scene.ts'

const box = (id: number, at: Vec3, material: number): SceneBox => ({
  id,
  min: at,
  max: [at[0] + 1, at[1] + 1, at[2] + 1],
  material,
  kind: 'row',
})

test('an object alone in its group lies in no merged cell, two of one material do', () => {
  const boxes = [box(1, [0, 0, 0], 0), box(2, [3, 0, 0], 0), box(3, [6, 0, 0], 1)]
  assert.deepEqual([...mergedIds(boxes, [])].sort(), [1, 2])
  // One added last takes its group's grid: in the cell of the one standing, merged with it; far
  // from it, alone.
  assert.deepEqual([...mergedIds(boxes, [box(4, [6.2, 0, 0], 1)])].sort(), [1, 2, 3, 4])
  assert.deepEqual([...mergedIds(boxes, [box(4, [9, 0, 0], 1)])].sort(), [1, 2])
})

test('the generated scenes merge most of their objects, their groups being a few dozen strong', () => {
  const { boxes, late } = visibleScene(1)
  const merged = mergedIds(boxes, late)
  assert.ok(merged.size > (boxes.length + late.length) / 2, `${merged.size} merged`)
})
