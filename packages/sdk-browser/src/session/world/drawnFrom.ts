import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Seat } from './seats.ts'

/**
 * The resource the world draws `mesh` from now: the one of the row it is seated on, once that row
 * is taken; none while it draws from no row. A mesh given another geometry draws from the row it
 * held until the session draws its new one with every page resident (`seats.ts`, `handOver`): until
 * then this is the resource of the geometry it wore. Two meshes wearing one geometry the same way
 * are drawn from one resource: a page knows a mesh handed over to a geometry once it is drawn from
 * the resource another mesh wearing it is drawn from.
 */
export function drawnFrom(seats: ReadonlyMap<Mesh, Seat>, mesh: Mesh): object | undefined {
  const seat = seats.get(mesh)
  return seat && seat.row >= 0 ? seat.batch.cut : undefined
}
