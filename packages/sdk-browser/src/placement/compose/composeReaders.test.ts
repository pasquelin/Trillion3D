// A link is never refused for what reads its row: waves, a soft body or a skeleton read the root's
// composed world; a row no root reads is composed for its readers, and handed to the roots pass once
// a growth brings it a root.
import { NO_INDEX } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { adoptRootedReaders, composeItems, composeWebgpuPlacements } from './gpuCompose.ts'
import { createPlacementRows, placementWorld, seatSourceColumn } from '../rows/rows.ts'
import { forgetRowRoots } from '../update.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { session, turn } from './composeSession.fixture.ts'

const local = (x: number) => turn(0).map((v, k) => (k === 12 ? x : v))
const product = (parent: number[], child: number[]) =>
  Array.from(
    multiplyMatrix4(new Float64Array(16), Float64Array.from(parent), Float64Array.from(child)),
  )

test('a row deformed by waves, a soft body or a skeleton is linked: the root it is read through composes', () => {
  const { rt, rows } = session()
  const sources = [{ waves: {} }, { softSource: {}, skeleton: {} }]
  seatSourceColumn(rows, sources as unknown as typeof rows.sources)
  const links = [0, 1].map((index) => ({ rows, index, local: turn(0) }))
  composeWebgpuPlacements(rt, {}, turn(0.2), links, true)
  assert.deepEqual([...rt.compose!.parentOf], [0, 0])
  // The world a deformation reads is the parent's times the local, as the roots read it.
  const world = rt.layout.selectionRoots[0].world.elements
  assert.deepEqual(Array.from(world), product(turn(0.2), turn(0)))
})

test('a parent with no row held and none given has nothing to follow: no refusal', () => {
  const { rt } = session()
  composeWebgpuPlacements(rt, {}, turn(0), [], false)
  composeWebgpuPlacements(rt, {}, turn(0), [], true)
})

test('a row no root reads is composed for its readers, and a root a growth brings takes it over', () => {
  const { rt, rows } = session()
  const extra = createPlacementRows(3),
    pending = createPlacementRows(2),
    parent = {}
  // A blended item reads row 1 of `extra` through its view, as the blend pass reads its copies.
  const item = { placement: { rows: extra, index: 1 }, matrix: placementWorld(extra, 1) }
  rt.blendState.blendGpu.push(item as never)
  extra.blended = true
  const links = [
    { rows, index: 0, local: turn(0) },
    { rows: extra, index: 1, local: local(5) },
    // A row whose root a growth has not built yet: no view reads it.
    { rows: pending, index: 0, local: local(7) },
  ]
  composeWebgpuPlacements(rt, parent, turn(0.3), links, true)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.3), local(5)))
  // The parent turns: the reader's row follows it, composed when it is read.
  composeWebgpuPlacements(rt, parent, turn(0.6), [], false)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.6), local(5)))
  // A growth builds the roots of both rows: the roots pass composes them from now on. The row a
  // blended copy reads stays composed for that copy too (`linkedRanks`): the other leaves this
  // module.
  const roots = rt.layout.selectionRoots as unknown as object[]
  // Each root carries its pages, as every root a growth brings does (`ClusterRoot.pages`).
  roots.push({
    placement: { rows: pending, index: 0 },
    world: placementWorld(pending, 0),
    pages: [],
  })
  roots.push({ placement: { rows: extra, index: 1 }, world: placementWorld(extra, 1), pages: [] })
  forgetRowRoots(roots as never)
  adoptRootedReaders(rt)
  assert.deepEqual([...rt.compose!.parentOf].slice(0, 4), [0, NO_INDEX, 0, 0])
  const held = [...rt.compose!.readers.values()].flat()
  assert.deepEqual(
    held.map(({ rows: read, index }) => [read === extra, index]),
    [[true, 1]],
    'the blended copy’s row alone is left to this module',
  )
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.6), local(5)))
})

test("a parent's move composes no reader's row: the product waits for a read, one a read", () => {
  const { rt } = session()
  const extra = createPlacementRows(3),
    parent = {}
  const item = { placement: { rows: extra, index: 2 }, matrix: placementWorld(extra, 2) }
  rt.blendState.blendGpu.push(item as never)
  extra.blended = true
  composeWebgpuPlacements(rt, parent, turn(0.1), [{ rows: extra, index: 2, local: local(1) }], true)
  const row = () => Array.from(extra.matrices.subarray(32, 48))
  const read = row()
  composeWebgpuPlacements(rt, parent, turn(0.9), [], false)
  composeWebgpuPlacements(rt, parent, turn(1.2), [], false)
  assert.deepEqual(row(), read, 'two moves: the row is not written')
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(1.2), local(1)))
  assert.deepEqual(row(), product(turn(1.2), local(1)), 'read once: composed at the last world')
})

test('a reader row linked to a new parent follows it alone, whatever the old parent does next', () => {
  const { rt } = session()
  const extra = createPlacementRows(2),
    a = {},
    b = {}
  const item = { placement: { rows: extra, index: 0 }, matrix: placementWorld(extra, 0) }
  rt.blendState.blendGpu.push(item as never)
  extra.blended = true
  composeWebgpuPlacements(rt, a, turn(0.2), [{ rows: extra, index: 0, local: local(3) }], true)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.2), local(3)))
  // The host links the row to B first, then frees A: the row follows B, never A.
  composeWebgpuPlacements(rt, b, turn(0.7), [{ rows: extra, index: 0, local: local(4) }], false)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.7), local(4)))
  composeWebgpuPlacements(rt, a, turn(0.9), [], true)
  composeWebgpuPlacements(rt, b, turn(1.1), [], false)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(1.1), local(4)))
  const held = [...rt.compose!.readers.values()].flat()
  assert.deepEqual(
    held.map(({ parent }) => parent === b),
    [true],
  )
})

test('two views of one row, each its own array, both read the row composed', () => {
  const { rt } = session()
  const extra = createPlacementRows(2),
    parent = {}
  const first = { placement: { rows: extra, index: 1 }, matrix: placementWorld(extra, 1) }
  const second = {
    placement: { rows: extra, index: 1 },
    matrix: { elements: new Float64Array(16) },
  }
  rt.blendState.blendGpu.push(first as never, second as never)
  composeWebgpuPlacements(rt, parent, turn(0.4), [{ rows: extra, index: 1, local: local(2) }], true)
  composeWebgpuPlacements(rt, parent, turn(0.8), [], false)
  assert.deepEqual(Array.from(first.matrix.elements), product(turn(0.8), local(2)))
  assert.deepEqual(Array.from(second.matrix.elements), product(turn(0.8), local(2)))
})

test('a blended item made after its row was linked follows the parent from its first read', () => {
  const { rt } = session()
  const extra = createPlacementRows(2),
    parent = {}
  // The row is linked before any item reads it, as a growth's new row is before its copy joins.
  composeWebgpuPlacements(rt, parent, turn(0.2), [{ rows: extra, index: 1, local: local(6) }], true)
  const item = { placement: { rows: extra, index: 1 }, matrix: placementWorld(extra, 1) }
  rt.blendState.blendGpu.push(item as never)
  extra.blended = true
  // The item is made (`growBlend`): it reads its row through the composition at once.
  composeItems(rt, [item as never])
  composeWebgpuPlacements(rt, parent, turn(0.5), [], false)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.5), local(6)))
})

test('a composition dropped with its root list leaves its readers plain, at their last world', () => {
  const { rt } = session()
  const extra = createPlacementRows(2),
    parent = {}
  const item = { placement: { rows: extra, index: 0 }, matrix: placementWorld(extra, 0) }
  rt.blendState.blendGpu.push(item as never)
  extra.blended = true
  composeWebgpuPlacements(rt, parent, turn(0.3), [{ rows: extra, index: 0, local: local(2) }], true)
  const roots = rt.layout.selectionRoots as unknown as object[]
  roots.pop()
  forgetRowRoots(roots as never)
  // Another list: the composition is made again, the old one held by no view.
  composeWebgpuPlacements(rt, {}, turn(0), [], false)
  assert.equal(Object.getOwnPropertyDescriptor(item.matrix, 'elements')?.get, undefined)
  assert.deepEqual(Array.from(item.matrix.elements), product(turn(0.3), local(2)))
})
