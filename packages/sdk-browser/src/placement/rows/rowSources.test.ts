// A reader of the rows' sources may skip its walk while the count their one writer moves stands
// (`rowFarFieldMoves`, `seatRowSources`). Every column of a row's sources — a table's `sources`, a
// world's batch's `owners`, a partition mesh's columns (`PlacedMesh.sources`) — and a table's field
// itself (`seatSourceColumn`) are read-only to the engine by their type, and the writer writes no
// row out of its table. Behind the type, a second net reads every package line by line: a cast of a
// column to a writable array, and a call of the writer, each written on one line, where expected.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Batch } from '../../session/world/seats.ts'
import { placedMesh } from '../../geometry/partition/rows.ts'
import { createPlacementRows, rowFarFieldMoves, seatRowSources, seatSourceColumn } from './rows.ts'
import { engineSources, PACKAGES } from './engineSources.fixture.ts'

// Each `@ts-expect-error` below fails the type check once its column can be written.
test('the type check refuses a case written past the writer, red once a column is writable', () => {
  const rows = createPlacementRows(2),
    mesh = new Mesh(),
    owners: (Mesh | null)[] = [null, null]
  seatSourceColumn(rows, owners)
  const batch = { rows, owners } as unknown as Batch,
    placed = placedMesh([{}], [], [owners]),
    at = rowFarFieldMoves()
  // @ts-expect-error -- a table's sources are read-only
  rows.sources![0] = mesh
  // @ts-expect-error -- a world's batch's owners are read-only
  batch.owners[1] = mesh
  const { owners: bound } = batch
  // @ts-expect-error -- under any name they are bound to
  bound[1] = null
  // @ts-expect-error -- a partition mesh's columns are read-only
  placed.sources![0][1] = mesh
  // @ts-expect-error -- and a batch's column is its own for good
  batch.owners = []
  const copy = rows.sources!.slice()
  copy[0] = null
  // @ts-expect-error -- and a table's, a copy of one case changed, by its one writer alone
  rows.sources = copy
  assert.equal(rowFarFieldMoves(), at, 'a write past the writer moves no count')
  seatRowSources(rows, owners, 0, 2, null)
  assert.equal(rowFarFieldMoves(), at + 1, 'the writer moves it once')
})

test('the one writer writes no row out of its table, at either end', () => {
  const rows = createPlacementRows(2),
    owners: (Mesh | null)[] = [null, null],
    mesh = new Mesh()
  seatRowSources(rows, owners, 1, rows.capacity + 3, mesh)
  assert.deepEqual(owners, [null, mesh], 'its rows alone: the column as long as the table')
  seatRowSources(rows, owners, -3, 1, mesh)
  assert.deepEqual(Object.keys(owners), ['0', '1'], 'its rows alone: none before its first')
  assert.deepEqual(owners, [mesh, mesh], 'its first row written')
})

/** A column of sources cast writable, on one line: a name of one (`sources`, `owners`), then a
 *  cast to an array type that is not read-only. */
const WRITABLE_CAST = /\b(?:sources|owners)\b.*\bas\s+(?!readonly\b|const\b)[^=;]*(?:\[\]|\bArray<)/

test('a column of sources is cast writable by its one writer alone, in every package', () => {
  const found: string[] = []
  for (const path of engineSources(PACKAGES))
    for (const line of readFileSync(path, 'utf8').split('\n'))
      if (WRITABLE_CAST.test(line)) found.push(relative(PACKAGES, path))
  assert.deepEqual(found.sort(), [
    // No row's source: the world DAG's sources, and the owners of a deformation's records.
    'sdk-browser/src/geometry/dag/pack/packAppend.ts',
    'sdk-browser/src/modules/deformation/frameRecords.ts',
    // The one writer.
    'sdk-browser/src/placement/rows/rows.ts',
  ])
})

test('the one writer is called by the writers of a row’s source, and by no other', () => {
  const call = /(?<!function )\bseatRowSources\(/g,
    found: string[] = []
  for (const path of engineSources(PACKAGES))
    for (const _ of readFileSync(path, 'utf8').matchAll(call)) found.push(relative(PACKAGES, path))
  assert.deepEqual(found.sort(), [
    // A streamed cell's row (`seatRow`).
    'sdk-browser/src/geometry/partition/placements.ts',
    // A world's batch grown (`size`).
    'sdk-browser/src/session/world/batches.ts',
    // A loaded model's row drawn, and its rows forgotten (`draw`, `forget`).
    'sdk-browser/src/session/world/models/modelMeshSource.ts',
    'sdk-browser/src/session/world/models/modelMeshSource.ts',
    // A mesh seated on its rows, and its rows parked (`own`, `park`).
    'sdk-browser/src/session/world/seats.ts',
    'sdk-browser/src/session/world/seats.ts',
  ])
})
