import test from 'node:test'
import assert from 'node:assert/strict'
import { placementWords } from './placementInfo.fixture.ts'
import { objectOffsetRow } from '../rows/page/offsetRow.ts'
import { markedDepthWord } from '../../../../sdk-core/src/contracts/markedDepthAbi.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'

const markedDepthWords = (rows: Parameters<typeof placementWords>[0]) =>
  placementWords(rows, 'markedDepth')

test('a placement carries the marked depth word of its object, zero for an object that does not ask', () => {
  const plain = object.mesh(geometry.box(1, 1, 1))
  const outlined = object.mesh(geometry.box(1, 1, 1))
  outlined.renderMarkedDepth = true
  outlined.markedDepthStencilValue = 9
  outlined.markedDepthStencilWriteMask = 2
  const rowOf = (node: typeof plain) => objectOffsetRow(node, [0, 0, 0])
  assert.deepEqual(markedDepthWords([rowOf(plain), rowOf(outlined), undefined]), [
    0,
    markedDepthWord(true, 9, 2),
    0,
  ])
})
