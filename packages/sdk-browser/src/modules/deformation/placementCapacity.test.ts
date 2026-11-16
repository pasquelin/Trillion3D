import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldBatches } from '../../session/world/batches.ts'
import type { Cut } from '../../session/world/cuts.ts'
import type { MaterialEntry } from '../../session/world/materials/materials.ts'
import { createWorldRanks } from '../../session/world/ranks.ts'

test('deformation row growth is taken in place while stable owners retain their rows', () => {
  const batches = createWorldBatches(
    () => {},
    () => ({}) as never,
    createWorldRanks(),
  )
  const cut = { key: 'morph', drawn: { deformation: { targets: [{}] } } } as unknown as Cut
  const material = { id: 1 } as MaterialEntry
  const first = new Mesh(),
    second = new Mesh()
  batches.seat(first, cut, material)
  const [batch] = batches.reopen()
  const rows = batch.rows
  assert.equal(rows!.sources![batches.seats.get(first)!.row], first)
  batches.seat(second, cut, material)
  let grown = false
  batches.growHeld(() => {}, {
    growsInPlace: () => true,
    growPlacements() {
      grown = true
    },
  })
  assert.equal(grown, true, 'the session is handed the larger rows')
  assert.notEqual(batch.rows, rows)
  assert.equal(batch.rows!.sources![batches.seats.get(first)!.row], first)
  assert.equal(batch.rows!.sources![batches.seats.get(second)!.row], second)
})
