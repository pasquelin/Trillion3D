import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Seat } from '../batches.ts'
import { hypot3 } from '../../../../../math/src/float/hypot.ts'
import { drawnAs, dropInstanceMarks, touchRows, type Handed, type PoseState } from './poseState.ts'
import { rowsOf } from '../seats.ts'
import { seatMaxDrawDistance, writePlacementRow } from '../../../placement/rows/rows.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import type { PageInstancedMesh } from '../../../geometry/pages/pageMesh.ts'
import { offsetSwitchesOf } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import {
  followEverySlot,
  holdMoves,
  IN_PLACE,
  sendSeatMoves,
  sendSlotMoves,
  type SlotMoves,
} from './poseSlots.ts'

/** A sprite's row, rewritten at every write (`spriteRow`). */
const spriteScratch = new Float64Array(16)

/**
 * The row of a sprite: where it stands and its scale on `x` and `y`, all the rasters read of it
 * (`spriteAt`), never its turn — a sprite is drawn by its position and its axes'
 * lengths alone. Its third axis, which no raster reads, is `(m − x, m − y, m)`, `m` the larger
 * scale: the cube of its pages (`runtimePrimitive.ts`), of half-width `r`, then spans `r·m` on
 * every axis of the world — the farthest a corner lies from the origin once scaled, whichever way
 * the camera or the material's rotation turns it, a long side laid along any world axis included.
 */
function spriteRow(world: ArrayLike<number>) {
  const x = hypot3(world[0], world[1], world[2]),
    y = hypot3(world[4], world[5], world[6]),
    m = Math.max(x, y)
  spriteScratch.fill(0)
  spriteScratch[0] = x
  spriteScratch[5] = y
  spriteScratch[8] = m - x
  spriteScratch[9] = m - y
  spriteScratch[10] = m
  for (let i = 12; i < 15; i++) spriteScratch[i] = world[i]
  spriteScratch[15] = 1
  return spriteScratch
}

/** Scratch of `instanceWorld`, then of `writeInstances`. */
const local = new Float64Array(16),
  placed = new Float64Array(16)

/** Placement `at` of an instanced mesh in the world, into `out`: the mesh's world times the
 *  placement's matrix, the one product of a world and a local matrix (`multiplyMatrix4`). */
export function instanceWorld(out: Float64Array, mesh: PageInstancedMesh, at: number) {
  copyMatrix4(local, mesh.instanceMatrix.array, 0, at * 16)
  return multiplyMatrix4(out, mesh.matrixWorld.elements, local)
}

/**
 * Writes placements `from` to `to` of a seated instanced mesh into their rows: each at its world
 * (`instanceWorld`), shown while the mesh is and the placement is among the `count` drawn and not
 * hidden (`getVisibleAt`) — a row parked otherwise, culled with the rest —, casting and drawn
 * within a distance as the mesh says. The rows written are named once, as one run.
 */
export function writeInstances(
  state: PoseState,
  mesh: PageInstancedMesh,
  seat: Seat,
  shown: boolean,
  from: number,
  to: number,
) {
  const rows = seat.batch.rows
  const last = Math.min(to, mesh.instanceMatrix.count - 1)
  if (!rows || seat.row < 0 || last < from) return
  // The mesh's switches, read once for every placement.
  const switches = offsetSwitchesOf(mesh),
    casting = nodeCasting(mesh, switches),
    max = switches.maxDrawDistance,
    count = mesh.count
  for (let at = from; at <= last; at++) {
    writePlacementRow(
      rows,
      seat.row + at,
      instanceWorld(placed, mesh, at),
      shown && at < count && mesh.getVisibleAt(at),
      casting,
    )
    seatMaxDrawDistance(rows, seat.row + at, max, true)
  }
  touchRows(state, seat.batch, seat.row + from, seat.row + last)
}

/** Writes one seated mesh's world matrix and flags into the row it is drawn from — whether it is
 *  shown (`writeRows`) — and into the rows it moves to, hidden (`writeMoves`). An instanced mesh
 *  seated so — given rows, a session that opens — writes every slot: the moves of the instances it
 *  wrote since its last write (`followEverySlot`) are held for the frame's write, which tells them
 *  in the rows it is seated on then (`PoseState.heldMoves`) — a session that opens lets them go.
 *  One `handed` over from the rows it was drawn from tells every slot at once (`sendHanded`). */
export function writeSeat(
  state: PoseState,
  mesh: Mesh,
  seat: Seat,
  chain: boolean,
  handed?: Handed,
) {
  const shown = drawnAs(state, mesh, chain)
  if (isInstancedNode(mesh)) {
    // Every placement written: the runs written since are no longer to write.
    dropInstanceMarks(state, mesh)
    const moves = followEverySlot(state.slots, mesh, shown)
    if (handed) sendHanded(state, mesh, seat, handed, moves)
    else holdMoves(state.heldMoves, mesh, moves)
  } else if (handed) sendHanded(state, mesh, seat, handed, IN_PLACE)
  writeRows(state, mesh, seat, shown)
  writeMoves(state, mesh)
}

/**
 * `mesh`, handed over to `seat` from the seat it was drawn from (`Handed`, `../seats.ts`
 * `handOver`): each slot told the row of the seat it left where the last drawn frame drew its
 * instance — its own, or that of the instance `moves` says it took in the same write
 * (`sendSeatMoves`) —, now, while the session still reads the rows it left, which this write parks
 * and may let go (`../contents.ts`, `letGoEmptied`); the rows it still moves to are told `moves`
 * among themselves. Its new rows were written hidden at its pose meanwhile, but under a parent the
 * session composes they follow that parent only once linked, and their roots join after the link:
 * they may hold a pose no frame drew.
 */
function sendHanded(
  state: PoseState,
  mesh: Mesh,
  seat: Seat,
  { from, follow }: Handed,
  moves: SlotMoves,
) {
  if (!seat.batch.rows || seat.row < 0 || !from.batch.rows || from.row < 0) return
  sendSeatMoves(follow, seat, from, moves, rowsOf(mesh))
  if (!moves.count) return
  for (const { batch, row } of state.movesOf(mesh))
    if (batch.rows && row >= 0) sendSlotMoves(follow, batch.rows, row, moves)
}

/** Writes `seat`, a row `mesh` moves to while it is drawn from another (`../seats.ts`), at its pose,
 *  hidden. The placements written since the last frame stay marked: the row it is drawn from takes
 *  them at the frame's write (`writeInstanceRuns`), and the rows it moves to with it. */
export const writeHidden = (state: PoseState, mesh: Mesh, seat: Seat) =>
  writeRows(state, mesh, seat, false)

/** Writes the rows `mesh` moves to (`PoseState.movesOf`) at its pose, hidden till its hand-over —
 *  placements `from` to `to` of an instanced mesh's —, wherever the row it is drawn from is written;
 *  where the session composes that row, they are linked with it (`poseLinks.ts`, `appendMoveLinks`;
 *  `poseInstances.ts`, `appendLinks`). */
export function writeMoves(state: PoseState, mesh: Mesh, from = 0, to = Infinity) {
  const moves = state.movesOf(mesh)
  for (let k = 0; k < moves.length; k++)
    if (isInstancedNode(mesh)) writeInstances(state, mesh, moves[k], false, from, to)
    else writeRows(state, mesh, moves[k], false)
}

/** Writes `mesh`'s world matrix — a sprite's row (`spriteRow`), an instanced mesh's placements
 *  (`writeInstances`) — and flags into the rows of `seat`: whether they are shown, how it casts
 *  (`nodeCasting`) and the distance it is drawn within (`seatMaxDrawDistance`). */
function writeRows(state: PoseState, mesh: Mesh, seat: Seat, shown: boolean) {
  if (isInstancedNode(mesh))
    return writeInstances(state, mesh, seat, shown, 0, mesh.instanceMatrix.count - 1)
  const rows = seat.batch.rows
  if (!rows || seat.row < 0) return
  const world = mesh.matrixWorld.elements
  const matrix = mesh.primitive === 'sprite' ? spriteRow(world) : world
  const switches = offsetSwitchesOf(mesh)
  writePlacementRow(rows, seat.row, matrix, shown, nodeCasting(mesh, switches))
  seatMaxDrawDistance(rows, seat.row, switches.maxDrawDistance, false)
  touchRows(state, seat.batch, seat.row, seat.row)
}
