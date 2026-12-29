import { joined, type JoinedObject } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { GpuSelection } from '../../../gpu/core/selection.ts'
import { commitGrownTables, dropGrownTables, holdListCaps } from '../queueGrowth.ts'
import { recutMain, recutView } from './runtimeState.ts'
import { MAIN_VIEW } from '../owner/cutOwner.ts'
import { createAsideCut } from '../aside.ts'
import { WORLD_ROOT_MARK } from '../worlds/worldLinks.ts'
import { DRAW_MARKS, ROOT_PARENT_MARK } from '../frameTable.ts'
import {
  flushRuntime,
  askRoot,
  parkRoot,
  updateRuntimeResidency,
  writeDrawDistance,
  writeMark,
  writeRootParentWords,
  type DagRun,
} from './runtimeOps.ts'
import { rewritePlacement, updateRuntimeWorlds } from './runtimeWorlds.ts'
import { appendRoots } from './runtimeAppend.ts'
import { fitsDagRoots } from '../pack/packAppend.ts'
import { cutReaders } from '../cut/cutReaders.ts'
import { cutBytes } from '../cut/cutBuffers.ts'
import { holdViewFilter } from '../viewFilterRegion.ts'
import { followCutCopies } from '../cutCopies.ts'
import { NO_PLACEMENT_BOXES, NO_PLACEMENT_EXTENT } from '../placement/placementBoxes.ts'
import { laidTree } from '../placement/placementTree.ts'

/**
 * THE PARTS OF THE CAMERA CUT'S FACE (`GpuSelection`, `runtime.ts`): each a set of its members over
 * the run, joined with their accessors kept (`joined`). `live` says whether the run is not yet
 * released.
 */

/** The members of the cut's face `selectionTables` builds. */
type TablesFace = JoinedObject &
  Pick<
    GpuSelection,
    | 'gpuBytes'
    | 'hostBytes'
    | 'visible'
    | 'visibleCap'
    | 'unread'
    | 'visibleAsked'
    | 'info'
    | 'edges'
    | 'infoWritten'
    | 'infoShift'
    | 'seats'
    | 'maskBuffer'
    | 'maskOffset'
    | 'postMaskOffset'
    | 'pageCount'
    | 'worldCapacity'
    | 'frames'
    | 'worlds'
    | 'previous'
  >

/** The cut's tables the passes beside it bind, and their sizes. */
export function selectionTables(run: DagRun): TablesFace {
  const { resources, state, uploadResidency, links } = run
  const { packed, pageCount, frames } = resources
  return joined({
    // The tables its growth made beside it and not in place yet among them, from their making.
    get gpuBytes() {
      return cutBytes(resources) + resources.beside.bytes
    },
    get hostBytes() {
      return frames.originBytes + uploadResidency.hostBytes + (links?.hostBytes ?? 0)
    },
    // The masks of the blended clusters the frame draws, the post pass's alone behind them, a bit a
    // page in `work` (`../shader/blendMaskWgsl.ts`): their readers bind one buffer at one offset
    // each. The visible clusters the rasters draw are `visible`, another buffer when its room grows.
    get visible() {
      return resources.visible
    },
    get visibleCap() {
      return resources.visibleCap
    },
    get unread() {
      return !state.last
    },
    get visibleAsked() {
      return Math.max(state.growVisible, state.makingVisible)
    },
    // Made wider as the packing takes more slots (`../slotGrowth.ts`), as each table read here.
    get info() {
      return resources.info
    },
    get edges() {
      return resources.edges
    },
    infoWritten: (first, count) => resources.infoWritten?.(first, count),
    infoShift: packed.infoShift,
    seats: run.seats,
    maskBuffer: resources.work,
    maskOffset: resources.workLayout.drawMask,
    postMaskOffset: resources.workLayout.postMask,
    get pageCount() {
      return packed.live?.pages ?? pageCount
    },
    worldCapacity: packed.worldCount,
    frames: frames.rows.view,
    get worlds() {
      return frames.worlds.view
    },
    get previous() {
      return frames.previous.table.view
    },
  })
}

/** The members of the cut's face `selectionPoses` builds. */
type PosesFace = JoinedObject &
  Pick<
    GpuSelection,
    | 'keepPoses'
    | 'posesDrawing'
    | 'posesDrawn'
    | 'followPoses'
    | 'poses'
    | 'keepPosesOf'
    | 'takeWorldsOf'
    | 'posesMoving'
    | 'composedPlacement'
    | 'unlinked'
    | 'treeFollowed'
    | 'treeParented'
    | 'groupOf'
    | 'treeSeating'
    | 'takeTraded'
    | 'groupsMoved'
  >

/** The placements' poses and tree: the tree's follower read at each call, one made as the tree
 *  asleep in the room wakes (`../tree/treeFollow.ts`, `runtimeAppend.ts`). */
export function selectionPoses(run: DagRun, live: () => boolean): PosesFace {
  const { frames, packed } = run.resources
  return joined({
    keepPoses: () => live() && frames.previous.keep(),
    posesDrawing: () => frames.previous.drawing(),
    posesDrawn: () => frames.previous.drawn(),
    followPoses: (pairs, count, weak) =>
      void (live() && frames.previous.follow(pairs, count, weak)),
    poses: frames.previous,
    keepPosesOf(older, ranks) {
      frames.previous.adopt(older.poses, ranks)
      for (const w of older.unlinked.take()) {
        const at = ranks ? ranks.of(w) : w
        if (at >= 0) rewritePlacement(run, at)
      }
    },
    takeWorldsOf: (older, ranks) => frames.previous.adoptWorlds(older.poses, ranks),
    get posesMoving() {
      return frames.previous.moving
    },
    composedPlacement(w, composed) {
      if (!composed && live()) rewritePlacement(run, w)
      run.tree?.touch(w)
    },
    unlinked: run.unlinked,
    // A tree asleep in the room is followed once it wakes: its kernels compiled from the first.
    treeFollowed: !!laidTree(packed),
    get treeParented() {
      return run.tree?.parented ?? !!packed.parentNode
    },
    groupOf: (w) => run.tree?.groupOf(w) ?? -1,
    // -1 without a tree: a tree woken counts from 0, so groups named before it are named again.
    get treeSeating() {
      return run.tree?.seating ?? -1
    },
    takeTraded: (visit) => run.tree?.takeTraded(visit),
    groupsMoved: (groups) => run.tree?.groupsMoved(groups),
  })
}

/** The members of the cut's face `selectionWorlds` builds. */
type WorldsFace = JoinedObject &
  Pick<
    GpuSelection,
    | 'world'
    | 'cellStates'
    | 'worldRevision'
    | 'epoch'
    | 'updateWorlds'
    | 'placeInCell'
    | 'waitRow'
    | 'switchedPages'
    | 'worldsMovedOnGpu'
  >

/** The world's cells and files, and the rows a pose moved. */
export function selectionWorlds(run: DagRun, live: () => boolean): WorldsFace {
  const { resources, state, links } = run
  const { packed, frames } = resources
  return joined({
    world: links,
    cellStates: packed.world && {
      // Another table once the packing took more slots (`../slotGrowth.ts`).
      get view() {
        return resources.group.cold
      },
      get base() {
        return packed.world!.stateBase
      },
      get cells() {
        return packed.world!.cells
      },
      get instances() {
        return packed.world!.instances
      },
      get files() {
        return packed.world!.fileBase
      },
      get links() {
        return packed.world!.linkBase
      },
    },
    get worldRevision() {
      return state.worldRevision
    },
    get epoch() {
      return state.epoch
    },
    set epoch(epoch) {
      state.epoch = epoch
    },
    updateWorlds: (next, named) => updateRuntimeWorlds(run, next, named),
    placeInCell: (w, cell, instance, file, main, actor) =>
      links?.placeInCell(w, cell, instance, file, main, actor),
    waitRow: (key, row, cell, instance, file, actor) =>
      links?.waitRow(key, row, cell, instance, file, actor),
    switchedPages: (visit) => links?.switched(visit),
    worldsMovedOnGpu(rows) {
      if (!live()) return
      state.worldRevision++
      // The world boxes of those rows are made again; the others stand. The next frame
      // keeps their poses (`../previousPoses.ts`).
      for (const w of rows) {
        run.boxes.mark(w)
        frames.previous.moved(w)
      }
    },
  })
}

/** The members of the cut's face `selectionPlacements` builds. */
type PlacementsFace = JoinedObject &
  Pick<
    GpuSelection,
    | 'growing'
    | 'commitGrownTables'
    | 'cutHeld'
    | 'holdLists'
    | 'appendRoots'
    | 'fitsRoots'
    | 'parkWorld'
    | 'askWorld'
    | 'markWorld'
    | 'drawDistanceWorld'
    | 'rootParentWorld'
    | 'drawDistances'
    | 'drawCopies'
    | 'cullPointMoved'
    | 'holdFilter'
  >

/** The growth of the cut's lists, and the roots and placements a host moves. */
export function selectionPlacements(run: DagRun, live: () => boolean): PlacementsFace {
  const { resources, state } = run
  // The cut's variant for copies runs once the tree's groups hold the copies' cull points, and only
  // while the cut is live — one made after the cut was let go never takes its place: one question,
  // made once, which every image's `drawCopies` hands on.
  const copiesReady = () => live() && (run.tree?.holdsCopyPoints ?? true)
  return joined({
    get growing() {
      return state.growing
    },
    commitGrownTables: () => live() && commitGrownTables(state),
    // What `tablesHeld` says, asked without growing anything: tables grown are made beside.
    get cutHeld() {
      return state.disposed || state.dead
    },
    holdLists: (caps) => live() && holdListCaps(resources, state, caps),
    appendRoots: (roots) => appendRoots(run, roots),
    fitsRoots: (roots) => fitsDagRoots(resources.packed, roots),
    parkWorld: (w, parked) => live() && parkRoot(run, w, parked),
    askWorld: (w, asking, held) => (live() ? askRoot(run, w, asking, held) : undefined),
    // An HLOD actor keeps its mark (`WORLD_ROOT_MARK`), one that names a draw
    // distance its bits (`DRAW_MARKS`, `drawDistanceWorld`) and an instance of an assembly its own
    // (`ROOT_PARENT_MARK`, `rootParentWorld`), whatever the root's bits.
    markWorld: (w, mark) =>
      live() &&
      writeMark(
        run,
        w,
        mark | (resources.packed.mark[w] & (WORLD_ROOT_MARK | DRAW_MARKS | ROOT_PARENT_MARK)),
      ),
    drawDistanceWorld: (w, distance) => live() && writeDrawDistance(run, w, distance),
    rootParentWorld: (w, parent, standIn) =>
      !live() || writeRootParentWords(run, w, parent, standIn),
    get drawDistances() {
      return !!resources.packed.drawDistance
    },
    drawCopies: (records) => void (live() && followCutCopies(resources, records, copiesReady)),
    cullPointMoved: (w) => void (live() && run.tree?.touch(w)),
    holdFilter: (bits) => (live() ? holdViewFilter(resources, bits) : undefined),
  })
}

/** The members of the cut's face `selectionBoxes` builds. */
type BoxesFace = JoinedObject &
  Pick<GpuSelection, 'cutTables' | 'placementBoxes' | 'placementExtent' | 'placementBoxesBytes'>

/** What the passes beside the cut read of it: its tables (`../cut/cutReaders.ts`), and the world boxes of its placements. */
export function selectionBoxes(run: DagRun, live: () => boolean): BoxesFace {
  return joined({
    // What the passes beside the cut read: its tables (`../cut/cutReaders.ts`).
    ...cutReaders(run, live),
    get placementBoxesBytes() {
      return run.boxes.hostBytes
    },
    placementBoxes: () => (live() ? run.boxes.boxes() : NO_PLACEMENT_BOXES),
    placementExtent: () => (live() ? run.boxes.extent() : NO_PLACEMENT_EXTENT),
  })
}

/** The members of the cut's face `selectionCut` builds. */
type CutFace = Pick<
  GpuSelection,
  | 'updateResidency'
  | 'finer'
  | 'isReady'
  | 'isChildReady'
  | 'recut'
  | 'measured'
  | 'dispatch'
  | 'encodePost'
  | 'bindPyramid'
  | 'peek'
  | 'aside'
  | 'failed'
  | 'landed'
  | 'flush'
  | 'dispose'
>

/** The residency, the dispatch, the aside cuts and the end of the run. */
export function selectionCut(run: DagRun, live: () => boolean, syncTables: () => void): CutFace {
  const { resources, state, uploadResidency } = run
  return {
    updateResidency: (next, changes) => updateRuntimeResidency(run, next, changes),
    finer: uploadResidency.finer,
    isReady: (page) => uploadResidency.isReady(page),
    isChildReady: (page) => uploadResidency.isChildReady(page),
    // The cluster cull reads the edges: the main view's cut in hand stands no more (`../cutStands.ts`).
    measured: () => recutView(resources.owner, MAIN_VIEW),
    recut() {
      if (live()) recutMain(resources.owner, state)
    },
    dispatch(next, shared) {
      syncTables()
      return run.dispatch(next, shared)
    },
    encodePost: (encoder, pyramid) => live() && run.encodePost(encoder, pyramid),
    bindPyramid: (pyramid) => run.bindPyramid(pyramid),
    peek: () => (state.dead ? null : state.last),
    aside: (primed) =>
      createAsideCut(resources, state, { copyOwed: run.copyOwed, syncTables }, primed),
    failed: () => state.dead,
    landed: () => state.pending.then(() => {}),
    flush: () =>
      flushRuntime(run, (uniforms) => {
        syncTables()
        run.dispatch(uniforms)
      }),
    dispose() {
      state.disposed = true
      state.dead = true
      // Tables made beside and not in place yet are none of the resources it releases.
      dropGrownTables(state)
      run.tree?.dispose()
      state.pending = state.pending.catch(() => {})
      resources.readbacks.destroy()
      resources.release()
    },
  }
}
