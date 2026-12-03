// What the seat tests share: a session stand-in that takes or refuses every batch handed to it and
// draws a row once told, the rows a mesh moves to noted as they are written hidden and as they are
// let go, and a cube drawn from its row in an opened session, then given another material entry.
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { MaterialEntry } from './materials/materials.ts'
import { createWorldBatches, type Batch, type Seat } from './batches.ts'
import { createWorldRanks } from './ranks.ts'
import { cutOf, wear } from './batches.fixture.ts'

export const mesh = () => ({}) as Mesh
export const entryOf = (id: number) =>
  ({ id, key: `m${id}`, material: {} }) as unknown as MaterialEntry
export const box = cutOf('box')

/** A session that takes every batch handed to it, or refuses it with `refusal`; a row draws all
 *  its pages once its rows are in `drawn`. The rows a mesh moves to are noted as they are written
 *  hidden at its pose (`hidden`), and as they are let go before its hand-over (`released`, each its
 *  batch and its first row). */
export function joining(refusal?: string) {
  const drawn = new Set<PlacementRows>()
  const handed: Batch[] = []
  const said: string[] = []
  const hidden: [Mesh, Seat][] = []
  const released: [Batch, number][] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source: unknown) => (handed.push(source as Batch), refusal),
    sourceResident: (rows: PlacementRows) => drawn.has(rows),
  }
  const refused = (what: string) => void said.push(what)
  const write = (moved: Mesh, seat: Seat) => void hidden.push([moved, seat])
  const release = ({ batch, row }: Seat) => void released.push([batch, row])
  const ranks = createWorldRanks()
  const batches = createWorldBatches(() => {}, wear, ranks, refused, undefined, write, release)
  return { batches, grow, drawn, handed, said, hidden, released }
}

/** `mesh` drawn from the seat it holds, as the world writes a seated row (`contents.ts`). */
export function show(batches: ReturnType<typeof createWorldBatches>, mesh: Mesh) {
  const { batch, row } = batches.seats.get(mesh)!
  batch.rows!.live[row] = 1
}

/** A cube drawn from its row in an opened session, then given another material entry: the batch
 *  of the entry handed to the session (`refusal`, its answer), the cube's new row taken. */
export function cubeMoved(refusal?: string) {
  const session = joining(refusal)
  const { batches, grow, handed } = session
  const cube = mesh()
  batches.seat(cube, box, entryOf(0))
  batches.reopen()
  show(batches, cube)
  const held = batches.seats.get(cube)!
  assert.equal(batches.seat(cube, box, entryOf(1)), false, 'no row to write yet')
  const joined = batches.join(() => assert.fail('it is drawn from a row already'), grow)
  assert.deepEqual(joined, handed, 'its new batch is handed to the session, nothing seated')
  return { ...session, cube, held }
}

/** Whether `seat`'s row is drawn. */
export const live = ({ batch, row }: Seat) => batch.rows!.live[row] === 1
