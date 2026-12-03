// What a mesh is drawn from: its seat's resource once its row is taken, none before.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { drawnFrom } from './drawnFrom.ts'
import type { Seat } from './seats.ts'

test('a mesh is drawn from its seat once its row is taken, from nothing before or with no seat', () => {
  const [seated, waiting, none] = [new Mesh(), new Mesh(), new Mesh()]
  const cut = { key: 'level 0' }
  const seats = new Map<Mesh, Seat>([
    [seated, { batch: { cut }, row: 3 } as unknown as Seat],
    [waiting, { batch: { cut }, row: -1 } as unknown as Seat],
  ])
  assert.equal(drawnFrom(seats, seated), cut)
  assert.equal(drawnFrom(seats, waiting), undefined, 'its row not taken yet')
  assert.equal(drawnFrom(seats, none), undefined)
})
