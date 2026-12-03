// A source whose row a parent composes on the GPU (`../compose/gpuCompose.ts`), moved into the blend
// pass and back (`classMove.ts`): the generation drawn after each move follows that parent at the
// local its row was last linked at, as the one it replaced did — never left at its row's own world.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { composeWebgpuPlacements } from '../compose/gpuCompose.ts'
import { rootRankOfRow } from '../update.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

const PARENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, -3, 1]
const lifted = (y: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1]

test('the generation a class move brings, and the one the move back draws again, follow the parent of their row', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const parent = {},
    rows = source.rows!
  const link = (y: number, whole: boolean) =>
    composeWebgpuPlacements(rt, parent, PARENT, [{ rows, index: 0, local: lifted(y) }], whole)
  link(1, true)
  const rank = () => rootRankOfRow(rt.layout.selectionRoots, rows, 0)
  const slot = rt.compose!.parentOf[rank()]
  const localOf = (at: number) =>
    Array.from(rt.compose!.localMats.subarray(at * MATRIX_VALUES, (at + 1) * MATRIX_VALUES))
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  assert.equal(rank(), 1, 'the blended generation reads the row')
  assert.equal(rt.compose!.parentOf[1], slot, 'it follows the parent')
  assert.deepEqual(localOf(1), lifted(1), 'at the local its row was linked at')
  // Its owner links the row at another local, then the material is written opaque again.
  link(2, false)
  writeMode(rt, [surface], 'opaque')
  assert.equal(rank(), 0, 'the opened generation reads the row again')
  assert.equal(rt.compose!.parentOf[0], slot, 'it follows the parent')
  assert.deepEqual(localOf(0), lifted(2), 'at the local its row was last linked at')
})

test('a move hands the rows a parent composes over in one composition of that parent, however many rows it composes', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface, 2)
  const { rt } = await movingSession([source])
  const parent = {},
    rows = source.rows!
  const links = (y: number) => [0, 1].map((index) => ({ rows, index, local: lifted(y + index) }))
  composeWebgpuPlacements(rt, parent, PARENT, links(1), true)
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  // Its owner links the rows at other locals: the generation parked holds the old ones.
  composeWebgpuPlacements(rt, parent, PARENT, links(3), false)
  // The move back, in the step of the write: each composition counted as the frame hears it.
  const { gate } = rt.run,
    heard = gate.engineMovedInPlace.bind(gate)
  let composed = 0
  gate.engineMovedInPlace = (cause) => {
    if (cause === CAUSE.placementsComposed) composed++
    heard(cause)
  }
  writeMode(rt, [surface], 'opaque')
  assert.equal(composed, 1, 'one composition for its parent, not one a row')
  const slot = rt.compose!.parentOf[0]
  for (const index of [0, 1])
    assert.equal(
      rt.compose!.parentOf[rootRankOfRow(rt.layout.selectionRoots, rows, index)],
      slot,
      'each row follows the parent',
    )
})
