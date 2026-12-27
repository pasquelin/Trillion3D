import { noteCopyMoved } from './copyMoves.ts'
import { moveRootRows } from '../frame/render/movedRoot.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { eachRankOfRow, followPlacementRows, MOVE_NONE, rootRankOfRow } from './update.ts'
import { resized } from '../../../math/src/sequence/resized.ts'
import { takeCellsMoved } from '../geometry/partition/rowCells.ts'
import { rootParentOf, standInOf, type PlacementOf, type PlacementRows } from './rows/rows.ts'
import { STAND_IN_FREE, STAND_IN_WAITING } from '../geometry/dag/frameTable.ts'
import { linkWorldCell, waitWorldRow } from '../frame/prepare/worldRoot.ts'
import { rootMark } from '../geometry/dag/placement/rootReach.ts'
import type { DrawDistance, RootParent } from '../geometry/selection/types.ts'
import { askNodeRoom } from './growth/growthOf.ts'
import { shadowsFollowDrawDistance } from '../lighting/shadows/casters/followChanges.ts'
import { CAUSE } from '../diagnostic/why/names.ts'

/** What a GPU cut holds of a root that its rows decide: parked or taken, its mark, the distances it
 *  is drawn at, the group above its root — its row's (`rootParentOf`), or its node's for a root no
 *  row places. */
type RootWords = {
  parked?: boolean
  mark?: number
  reach?: number
  drawDistance?: DrawDistance
  placement?: PlacementOf
  rootParent?: RootParent
}

/** The words of root `rank` in `cut` written as `root` says them now, each where it differs: a group
 *  the cut cannot hold asks for a cut that can (`askNodeRoom`). The one writer of them, for a root
 *  that flipped (`flipWorld`) and for every root as a cut is adopted (`../frame/prepare/cut.ts`,
 *  `adoptCut`). A cut that is not the running one — made beside it, not adopted yet — is refused:
 *  its adoption writes every word from the rows as they stand then. */
export function writeRootWords(
  rt: WebgpuPagesRuntime,
  cut: NonNullable<WebgpuPagesRuntime['run']['gpuSelection']>,
  rank: number,
  root: RootWords,
) {
  if (cut !== rt.run.gpuSelection) return
  cut.parkWorld(rank, !!root.parked)
  cut.markWorld(rank, rootMark(root))
  cut.drawDistanceWorld(rank, root.drawDistance)
  const parent = rootParentOf(root)
  if (!cut.rootParentWorld(rank, parent, parent && standInWord(rt, root))) askNodeRoom(rt)
}

/** The stand-in `root`'s row names as the cut reads it (`STAND_IN_WORD`): its rank plus one, waiting
 *  while no rank reads its seat's row, free for a group compiled into the scene. */
function standInWord(rt: WebgpuPagesRuntime, root: RootWords) {
  const standIn = standInOf(root)
  if (!standIn) return STAND_IN_FREE
  // Its seat as it stands: a mesh moved holds another (`StandIn`).
  const seat = standIn.seat(),
    rows = seat?.batch.rows
  const rank =
    seat && rows && seat.row >= 0 ? rootRankOfRow(rt.layout.selectionRoots, rows, seat.row) : -1
  return rank < 0 ? STAND_IN_WAITING : rank + 1
}

/** Hands a root that was parked or taken, or began or stopped casting, or is drawn at other
 *  distances, or has another group above its root, to the GPU cut. */
export const flipWorld = (rt: WebgpuPagesRuntime) => (rank: number, root: RootWords) => {
  // A row write: the running cut holds it at once (`RunState.rowsEpoch`).
  rt.run.rowsEpoch++
  const cut = rt.run.gpuSelection
  if (cut) writeRootWords(rt, cut, rank, root)
  // Whether it casts (`MOBILITY_SHADOWLESS`) is its mobility's: the caster passes skip it. A root
  // parked leaves its cache state: a placement that takes its row later starts static.
  if (root.parked) rt.lights.mobility.park(rank)
  rt.lights.mobility.touch(rank)
  // Shown or hidden, it lies in one plane with others or no longer does.
  rt.vis.coplanar?.looked(rank)
  // A row parked or taken lies in its cell, or in none, from now on (`worldRoot.ts`).
  linkWorldCell(rt, rank)
}

/** Weighs a root's pose once (`followPlacementRows`' `posed`): a pose that moved is taken as a move;
 *  one within a float32 step — a parked body posed again — is none: the world sent is the one drawn.
 *  A move may lay it in one plane with others, or take it out of one (`coplanar/`). */
const posedWorld = (rt: WebgpuPagesRuntime) => (rank: number, world: ArrayLike<number>) => {
  const { mobility } = rt.lights
  const move = !mobility.sized(rank)
    ? mobility.move(rank, world)
    : mobility.holds(rank, world, rt.layout.selectionRoots[rank]?.localBox)
      ? MOVE_NONE
      : mobility.move(rank, world, true)
  if (move !== MOVE_NONE) rt.vis.coplanar?.looked(rank)
  return move
}

/**
 * Rows of an instance buffer the WebGPU page raster was opened with were written. The roots read
 * their worlds from the rows, so nothing is copied: their boxes are reprojected, a parked row
 * leaves the GPU cut's first queue and a taken one enters it (`parkWorld`), a row that stops or
 * starts casting leaves or enters every light cut (`markWorld`), the page rows of the
 * roots that read them are rewritten, and them alone (`moveRootRows`), a row whose cell moved or
 * that was parked or taken is linked to the HLOD 0 cell it lies in (`linkWorldCell`), and the
 * frame learns that
 * poses moved — the worlds go up in one write at the next image, and the shadow pages the change
 * touched are drawn again: their moving casters only, once the placements are known to move
 * (`../lighting/shadows/casters/mobility.ts`); the record of a root whose copy's random number or
 * fade group changed is made again, and that alone (`PlacementRows.instanceMoved`), the image
 * drawn again though nothing moved. No table is resized and nothing is prepared again.
 */
export const updateWebgpuPlacements = (
  rt: WebgpuPagesRuntime,
  rows: PlacementRows,
  from: number,
  to: number,
) => updateWebgpuPlacementRuns(rt, rows, [from, to], 1)

/** The rows given another placer since they were last followed, where the coplanar layers read it:
 *  with none, a row that moves looks nothing up. */
const rowsPlacedAnew = (rt: WebgpuPagesRuntime, rows: PlacementRows) =>
  rt.vis.coplanar && rows.placedAnew?.size ? rows.placedAnew : undefined

/** `updateWebgpuPlacements` of the `runs` runs of rows `pairs` holds as `[first, last]`: every root
 *  of them follows before any cell is linked, and the scene moves once. */
export function updateWebgpuPlacementRuns(
  rt: WebgpuPagesRuntime,
  rows: PlacementRows,
  pairs: ArrayLike<number>,
  runs: number,
) {
  const { run, layout, lights } = rt,
    { mobility } = lights
  // Each moved root's pose is the mobility's to weigh: a moving caster only once it was moving
  // already (`../lighting/shadows/casters/mobility.ts`); a root shown or hidden, or turned to cast
  // or not, in place, is handed on by `flipWorld`.
  const flip = flipWorld(rt),
    posed = posedWorld(rt)
  // A copy's data changed where nothing moved: the image is drawn again all the same.
  let seated = false
  const placedAnew = rowsPlacedAnew(rt, rows)
  const follow = (rank: number, distant: boolean, reseated: boolean, shown: boolean) => {
    // A row seated on another mesh is another primitive: it arrives anew (`mobility.reseat`), in
    // the order the object it draws now was placed in (`coplanar/placedSerial.ts`).
    if (reseated) {
      mobility.reseat(rank)
      rt.vis.coplanar?.seated(rank)
      arrives(rt, rank, false)
    } else if (shown) arrives(rt, rank, true)
    // Another placement wrote the row: it reads the order that one was placed in.
    if (placedAnew?.delete(layout.selectionRoots[rank].placement!.index))
      rt.vis.coplanar!.looked(rank)
    moveRootRows(rt, layout.selectionRoots[rank], rank)
    if (distant) shadowsFollowDrawDistance(rt, rank)
    if (remakeCopy(rt, rows, rank)) seated = true
  }
  let moved = false
  for (let r = 0; r < runs; r++) {
    const first = pairs[r * 2],
      last = pairs[r * 2 + 1]
    if (followPlacementRows(layout.selectionRoots, rows, first, last, flip, posed, follow, layout))
      moved = true
  }
  // A row its cell placed or left lies in that cell's HLOD 0 cell now, or none (`worldRoot.ts`). A
  // row no root reads yet keeps its note for the growth that brings its root, its cell counting it
  // as a placement not resident meanwhile (`waitWorldRow`), unless the blend pass draws its buffer:
  // no root may ever read it. A link moved is drawn by the next image, even still.
  let linked = false
  takeCellsMoved(rows, (index) => {
    const rank = rootRankOfRow(layout.selectionRoots, rows, index)
    if (rank >= 0) linkWorldCell(rt, rank)
    // A blended row's items read its cell in their records (`ITEM_HLOD`).
    else if (rows.blended) rt.blendState.proxiesMoved = true
    waitWorldRow(rt, rows, index, rank)
    linked = true
    return rank >= 0 || !!rows.blended
  })
  followBlendedCopies(rt, rows)
  // Blend items posed by these rows read them in place: the frame only has to be drawn again,
  // and their boxes follow at its world refresh (`refreshBlendWorlds`).
  if (!moved && !linked && !seated && !rows.blended) return
  // Poses moved and rows were parked or taken: no node entered or left the source graph, so
  // the watched set stands (`frame/gate/gateCore.ts`), and the host index already holds its worlds.
  run.gate.engineMovedInPlace(CAUSE.placementsMoved)
}

/** The placements of the pairs `followWebgpuPlacements` hands the cut: a scratch, grown, never made
 *  per call; and the one pair `arrives` hands it. */
let followed = new Int32Array(16)
const arrival = new Int32Array(2)

/** Placement `rank`, whose row was seated on another mesh, is new there: its previous pose is its
 *  own once the frame posed it (`GpuSelection.followPoses`, a newcomer), never the pose the row's
 *  former owner was drawn at — a row a mesh takes from another, or takes again after another, as
 *  a scene streams in and its meshes change rows. `shown` again after its row was parked — a
 *  placement of a model taking the run of rows one destroyed gave back (`placeRun`), a model back
 *  in the scene where it was not posed meanwhile —, it is one unless the session named the
 *  instance it follows (`weak`): what was drawn at its row last was another's, or none. */
function arrives(rt: WebgpuPagesRuntime, rank: number, weak: boolean) {
  arrival[0] = rank
  arrival[1] = -1
  rt.run.gpuSelection?.followPoses(arrival, 1, weak)
}

/**
 * Rows `moves[2i]` of `rows` hold, since the last send, the instance row `moves[2i + 1]` of `from`
 * held — `rows` themselves, or the rows a mesh handed over left (`../session/world/seats.ts`); -1,
 * one new to its slot (`../session/world/poses/poseSlots.ts`) —, `count` pairs: each pair's
 * placements, the ranks of the roots that read the rows (`eachRankOfRow`), handed to the cut's kept
 * poses (`GpuSelection.followPoses`), which give each the pose the other held at the last drawn
 * frame. A row no root reads — a blended surface's, one not joined yet — follows nothing; one whose
 * former row no root reads is a newcomer.
 */
export function followWebgpuPlacements(
  rt: WebgpuPagesRuntime,
  rows: PlacementRows,
  moves: ArrayLike<number>,
  count: number,
  from: PlacementRows = rows,
) {
  const selection = rt.run.gpuSelection
  if (!selection || count <= 0) return
  const roots = rt.layout.selectionRoots
  let n = 0,
    paired = 0
  const now = (rank: number) => {
    followed = resized(followed, 2 * n + 2)
    followed[2 * n] = rank
    followed[2 * n++ + 1] = -1
  }
  // The actors a row poses, each with its own at the former row: laid in the same order.
  const before = (rank: number) => {
    if (paired < n) followed[2 * paired++ + 1] = rank
  }
  for (let i = 0; i < count; i++) {
    const was = moves[2 * i + 1]
    paired = n
    eachRankOfRow(roots, rows, moves[2 * i], now)
    if (was >= 0) eachRankOfRow(roots, from, was, before)
  }
  if (n) selection.followPoses(followed, n)
}

/** The record of root `rank` made again from its row where its copy's random number, fade group or
 *  centre changed (`PlacementRows.instanceMoved`), the rank noted for the scene trace's copy words
 *  (`copyMoves.ts`): whether it was, the image then drawn again, still or not. None is looked for
 *  while no row of `rows` moved. */
function remakeCopy(rt: WebgpuPagesRuntime, rows: PlacementRows, rank: number) {
  if (!rows.instanceMoved?.size) return false
  const index = rt.layout.selectionRoots[rank]?.placement?.index
  if (index === undefined || !rows.instanceMoved.delete(index)) return false
  rt.layout.clusters.placementInfo.mark(rank)
  noteCopyMoved(rt.vis.copyMoves, rank)
  return true
}

/** A blended row's copies whose data changed: their items' records follow at the next image
 *  (`writeItemCopy`), no root reading them. */
function followBlendedCopies(rt: WebgpuPagesRuntime, rows: PlacementRows) {
  if (!rows.blended || !rows.instanceMoved?.size) return
  rows.instanceMoved.clear()
  rt.blendState.proxiesMoved = true
}
