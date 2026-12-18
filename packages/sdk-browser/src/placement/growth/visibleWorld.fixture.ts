// A WORLD WHOSE MERGED CELLS LAND IN ANY ORDER (#1618): a session of plain placements on the kit's
// device (`../append/appendSession.fixture.ts`), cut into cells of consecutive rows, each merged as
// the run-time assemblies merge it (`../../session/world/assemblies/`): its merged mesh joins the
// session as a source of one placement (`addWebgpuPlacements`), goes live once its pages are
// resident — the gate of `stepping.ts`, `webgpuSourceResident` — and its placements then name the
// group above their roots (`writeParents`, the assemblies' own writer), undone at any time: its
// placements given back, its mesh's row parked, its source let go later. Between them, everything
// the session does on its own clock: a node room asked, a cut made beside the running one, its
// making landing, its swap, a reopen of every live cell, roots let go for a compaction, and frames.
// Each event is the engine's own call; the order alone is the fuzz's. Each frame is judged
// (`visibleVerdict.fixture.ts`): a member drawn by nothing inside the frustum is missing.
import { session } from '../append/appendSession.fixture.ts'
import { writeParents, type Merged } from '../../session/world/assemblies/merged.ts'
import type { Seat } from '../../session/world/seats.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { updateWebgpuPlacements } from '../webgpuPlacements.ts'
import { webgpuSourceResident } from '../append/webgpuAppend.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { askNodeRoom } from './growthOf.ts'
import { startGrownCut } from './grownCutStart.ts'
import { adoptGrownCut, joinLandedRoots } from '../webgpuGrownCut.ts'
import { uploadWorlds } from '../../frame/render/worldUpload.ts'
import { cameraSelectionUniforms } from '../../gpu/core/selection.ts'
import { engineCamera } from '../../camera/camera.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { CUT_PARENT_FLOATS } from '../../wasm/cutAbi.ts'
import type { Random } from '../../../../math/src/sequence/random.ts'
import {
  ANOTHER_WORLD,
  judgeCut,
  type Missing,
  type Ranked,
  type StandIn,
} from './visibleVerdict.fixture.ts'

/** A merged cell's mesh: its row, the rows it holds, its source, the assemblies' record of it. */
type Owner = StandIn & {
  source: DrawSource
  merged: Merged
  seats: Map<object, Seat>
  live: boolean
  undone: boolean
}
type Cell = { members: number[]; error: number; owner?: Owner }

/** The error of a cell's group: one that never shows at the view (its placements give way), or one
 *  that always does (they draw themselves, their merged mesh beside them). */
const HIDDEN_ERROR = 1e-4,
  SHOWN_ERROR = 100
/** The roots a compaction asks let go at least (`compactionDue`). */
const COMPACTED = 64

/** The camera over the session's first `count` rows, which stand along the first axis 2.5 apart. */
function viewOver(count: number) {
  const camera = G.perspectiveCamera(60, 16 / 9, 0.1, 2000)
  const middle = ((count - 1) * 2.5) / 2
  camera.position.set(middle, 0, middle + 12)
  camera.lookAt(middle, 0, 0)
  camera.updateMatrixWorld()
  return cameraSelectionUniforms(engineCamera(camera), 1, [1280, 720])
}

/** A session of `members` placements cut into cells of `side` rows, each cell's group of an error
 *  `random` draws, and its events. */
export async function visibleWorld(members: number, side: number, random: Random) {
  const world = await session(members)
  const { rt } = world
  const rows = rt.layout.selectionRoots[0].placement!.rows
  const view = viewOver(members)
  const cells: Cell[] = []
  for (let first = 0; first < members; first += side) {
    const error = random() < 0.8 ? HIDDEN_ERROR : SHOWN_ERROR
    cells.push({
      members: Array.from({ length: Math.min(side, members - first) }, (_, k) => first + k),
      error,
    })
  }
  const owners: Owner[] = []
  const letGo: DrawSource[] = []
  const touch = (batch: { rows?: PlacementRows }, row: number) =>
    updateWebgpuPlacements(rt, batch.rows!, row, row)
  const stats = { standIns: 0, swaps: 0, frames: 0 }

  /** Cell `cell`'s merged mesh lands: a source of one placement, its group per member. */
  const merge = async (cell: Cell) => {
    const { refused, source, rows: own } = await world.add(1)
    if (refused) return
    const order = cell.members.map((row) => ({ row }))
    const parents = new Float64Array(order.length * CUT_PARENT_FLOATS)
    order.forEach((_, k) => parents.set([cell.error, 0, 0, 0, 1.5], k * CUT_PARENT_FLOATS))
    const seats = new Map<object, Seat>(
      order.map((key) => [key, { batch: { rows }, row: key.row } as unknown as Seat]),
    )
    // Its mesh's own seat: the stand-in its placements name (`writeParents`).
    const mesh = {}
    seats.set(mesh, { batch: { rows: own }, row: 0 } as unknown as Seat)
    const merged = {
      owner: mesh,
      cut: {},
      order,
      parents,
      live: false,
      waited: 0,
    } as unknown as Merged
    const holds = new Set(cell.members)
    cell.owner = { rows: own, row: 0, holds, source, merged, seats, live: false, undone: false }
    owners.push(cell.owner)
  }
  /** Its placements name their group, or none (`goLive`). */
  const goLive = (owner: Owner, on: boolean) => {
    owner.live = on
    writeParents(owner.merged, on, owner.seats as never, touch as never)
  }
  /** The cell undone (`undo`): its placements given back, its mesh's row parked, its source let go
   *  at a later event. */
  const undo = (cell: Cell) => {
    const owner = cell.owner!
    if (owner.live) goLive(owner, false)
    owner.undone = true
    owner.rows.live[owner.row] = 0
    updateWebgpuPlacements(rt, owner.rows, owner.row, owner.row)
    letGo.push(owner.source)
    cell.owner = undefined
  }
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
  const making = () => rt.growth?.making
  /** The events that may happen now, each named. */
  const events = (): [string, () => unknown][] => {
    const unmerged = cells.filter((cell) => !cell.owner)
    const waiting = cells.filter(({ owner }) => owner && !owner.live)
    const ready = waiting.filter(({ owner }) => webgpuSourceResident(rt, owner!.rows, owner!.row))
    const merged = cells.filter((cell) => cell.owner)
    const live = cells.filter(({ owner }) => owner?.live)
    const all: [string, false | (() => unknown)][] = [
      ['merge lands', unmerged.length > 0 && (() => merge(pick(unmerged)))],
      ['merge goes live', ready.length > 0 && (() => goLive(pick(ready).owner!, true))],
      ['cell undone', merged.length > 0 && (() => undo(pick(merged)))],
      ['source let go', letGo.length > 0 && (() => releaseWebgpuPlacements(rt, letGo.shift()!))],
      ['node room asked', () => askNodeRoom(rt)],
      ['cut made beside', !making() && (() => startGrownCut(rt))],
      ['making lands', !!making() && (() => making())],
      ['swap', () => swap()],
      ['reopen', live.length > 0 && (() => live.forEach(({ owner }) => goLive(owner!, false)))],
      ['roots let go', () => compaction()],
      ['frame', () => frame()],
    ]
    return all.filter((event): event is [string, () => unknown] => !!event[1])
  }
  /** Roots joined and let go at once: a compaction is due once they outnumber those that stay. */
  const compaction = async () => {
    const { refused, source } = await world.add(COMPACTED)
    if (!refused) letGo.push(source)
  }
  const missing: (Missing & { at: string })[] = []
  /** The events played so far, by name. */
  const trace: string[] = []
  /** The running cut judged as it stands, each member it finds missing noted with the events
   *  before it and `when`; its verdicts. */
  const judge = (when: string, worlds = false) => {
    const cut = rt.run.gpuSelection!
    const judged = judgeCut(cut, rt.layout.selectionRoots as readonly Ranked[], view, rows, owners)
    const at = trace.join(' > ') + when
    for (const one of judged.missing)
      if (!worlds || one.why.startsWith(ANOTHER_WORLD)) missing.push({ ...one, at })
    return judged.verdicts
  }
  /** A frame as its entry takes it: the cuts landed joined (`joinLandedRoots`), the worlds sent
   *  (`uploadWorlds`), the cut made, then judged. A cut adopted, or roots joined, has its worlds
   *  judged at once too, before the frame's upload: what its tables hold then is what a dispatch
   *  before that upload reads, the rows' own (`adoptCut`), never a world it holds none of. Its
   *  words go up as its first dispatch syncs its tables: judged after it. `landed` false, a frame
   *  whose entry finds nothing landed: a cut made beside is not joined yet. */
  /** A cut made beside adopted, if one is ready (`adoptGrownCut`): a swap counted only where the
   *  running cut is another — roots taken in place by the running one swap nothing. */
  const swap = () => {
    const before = rt.run.gpuSelection
    adoptGrownCut(rt)
    if (rt.run.gpuSelection !== before) stats.swaps++
  }
  const frame = (landed = true) => {
    const before = rt.run.gpuSelection,
      held = rt.layout.selectionRoots.length
    if (landed) joinLandedRoots(rt)
    if (rt.run.gpuSelection !== before) stats.swaps++
    if (rt.run.gpuSelection !== before || rt.layout.selectionRoots.length !== held)
      judge(' (at its adoption, before the upload)', true)
    uploadWorlds(rt)
    // The frame's cut holds the rows at their epoch once the worlds went up (`uploadWorlds`).
    const { epoch } = rt.run.gpuSelection!
    if (epoch !== rt.run.rowsEpoch)
      throw new Error(`CUT_EPOCH_STALE: the cut at ${epoch}, the rows at ${rt.run.rowsEpoch}`)
    rt.run.gpuSelection!.dispatch(view)
    const verdicts = judge('')
    stats.frames++
    stats.standIns += verdicts.filter((verdict) => verdict === 'stand-in').length
  }
  /** Plays `count` events drawn at random, then lands what is in flight and draws two frames. */
  const play = async (count: number) => {
    for (let k = 0; k < count; k++) {
      const [name, run] = pick(events())
      trace.push(name)
      await run()
    }
    await making()
    trace.push('making lands')
    frame()
    frame()
  }
  return {
    rt,
    cells,
    play,
    frame,
    swap,
    add: world.add,
    merge,
    goLive,
    undo,
    missing,
    stats,
    dispose: world.dispose,
  }
}
