import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { matrixWindingCw } from '../../../../math/src/matrix/orientation.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'

import { noteWorldMoved } from './movedWorlds.ts'
import { holdTurnReach } from '../../geometry/dag/placement/rootReach.ts'
import { extendSpan } from '../../../../math/src/sequence/span.ts'
import { noteRootLocal, noteRootWorld } from '../../placement/roots/rootWorlds.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import { SPRITE_UNCULLED } from '../../visibility/shader/spriteWgsl.ts'
import { worldMoved, worldVersion } from '../../geometry/selection/rootWorld.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What a moved root rewrites: the memos its world feeds, its transparent entries' corners, and the
 *  runtime's list of moved placements, which names it (`movedWorlds.ts`). */
export type MovedRootTarget = Pick<WebgpuPagesRuntime, 'rootWorlds'> & {
  run?: Parameters<typeof noteWorldMoved>[0] & {
    gpuSelection?: Parameters<typeof holdTurnReach>[1]
  }
  blendState: {
    occlusionEpoch: number
    occlusionMoved?: { from: number; to: number }
    occlusionPosed?: { mark(entry: number): void }
    table?: { entryOf(page: number): number }
  }
}

/**
 * The world of one placement moved: only what reads it follows, and no word of a cluster is
 * written here; a sprite's turn is taken again at it (`followTurn`).
 * Its CPU box and stretch are taken again when read (`worldMoved`); its world goes to the GPU
 * (`rootWorlds.ts`), which the decode of the clusters it draws reads (`../../visibility/decode/`),
 * and the winding that picks each cluster's face mode is taken from it there. Placement `rank` is
 * named beside that send: its world alone goes up to the cut (`movedWorlds.ts`), and the GPU cut's
 * tree fits again the group of the pose its send says moved (`updateWorlds`). A transparent
 * placement's own transparent entries have their corners derived again (`occlusionPosed`).
 */
export function moveRootRows(rt: MovedRootTarget, root: ClusterRoot<PageRec>, rank: number) {
  worldMoved(root, rank)
  if (rt.run) noteWorldMoved(rt.run, rank)
  noteRootWorld(rt, rank)
  followTurn(rt, root, rank)
  poseEntries(rt, root)
  // Its winding is taken at its new world version (`winding.ts`).
  root.windingCw = matrixWindingCw(root.world.elements)
  root.windingEpoch = worldVersion(root)
}

/** The linear part of the world each sprite root's turn was last taken at (`followTurn`). */
const turnedAt = new WeakMap<ClusterRoot<PageRec>, Float64Array>()

/** Whether `root`'s world's linear part moved since its turn was last taken, held now if it did. */
function linearMoved(root: ClusterRoot<PageRec>) {
  const e = root.world.elements
  let held = turnedAt.get(root)
  if (!held) turnedAt.set(root, (held = new Float64Array(9)).fill(NaN))
  let moved = false
  for (let k = 0; k < 9; k++) {
    const value = e[k + Math.floor(k / 3)]!
    if (held[k] !== value) {
      held[k] = value
      moved = true
    }
  }
  return moved
}

/**
 * A ROOT'S WORLD MOVED, ITS SPRITE'S TURN FOLLOWS — a move of its own (`moveRootRows`), a parent's
 * composing it (`../../placement/compose/`), a scene sent again whole (`worldUpload.ts`): for a
 * sprite that shrinks with distance whose world's linear part moved, its turn reach is taken again
 * and its mark sent with it (`holdTurnReach`), its transparent entries' boxes sent again when that
 * reach moved (`markRootEntries`) — the depth test reads them —, and its local box sent again, the
 * box its quad turns in (`noteRootLocal`). A move that only carries it along takes nothing again.
 */
export function followTurn(
  rt: Pick<MovedRootTarget, 'run' | 'blendState' | 'rootWorlds'>,
  root: ClusterRoot<PageRec>,
  rank: number,
) {
  const mark = root.mark ?? 0
  if (!(mark & MARK_BITS.sprite) || mark & SPRITE_UNCULLED || !linearMoved(root)) return
  if (holdTurnReach(root, rt.run?.gpuSelection, rank))
    markRootEntries(rt, root, 0, root.pages.length - 1)
  noteRootLocal(rt, rank)
}

/** A root's world moved — a move of its own, or its parent's composing it on the GPU
 *  (`../../placement/compose/gpuComposeSlot.ts`): a blended root's entries have their corners derived
 *  again from its world (`../../blend/transparent/entryCorners.ts`), every entry's without a table; an
 *  opaque root holds no entry. */
export function poseEntries(rt: Pick<MovedRootTarget, 'blendState'>, root: ClusterRoot<PageRec>) {
  if (!rootBlends(root)) return
  const { blendState } = rt
  eachEntry(
    blendState,
    blendState.occlusionPosed,
    root.packedBase ?? -1,
    0,
    root.pages.length - 1,
    markPosed,
  )
}

const markPosed = (posed: { mark(entry: number): void }, entry: number) => posed.mark(entry)

/** Each transparent entry of a blended root's pages `from` to `to`, from packed rank `base`, handed
 *  to `visit` with `target`; without a table, a target or a base, every entry's corners are derived
 *  again instead (`occlusionEpoch`). */
function eachEntry<Target>(
  blendState: MovedRootTarget['blendState'],
  target: Target | undefined,
  base: number,
  from: number,
  to: number,
  visit: (target: Target, entry: number) => void,
) {
  const { table } = blendState
  if (!table || !target || base < 0) {
    blendState.occlusionEpoch = -1
    return
  }
  for (let page = from; page <= to; page++) {
    const entry = table.entryOf(base + page)
    if (entry >= 0) visit(target, entry)
  }
}

/**
 * Declares a blended root's transparent entries of its pages `from` to `to` moved: their corners are
 * sent again (`eachEntry`). No pose moved here: a dynamic page's vertices lie in another box
 * (`PageRec.moved`), or its root holds another reach. An opaque root's clusters read their bounds
 * from the cut's own tables, so none of theirs is written.
 */
export function markRootEntries(
  rt: Pick<MovedRootTarget, 'blendState'>,
  root: ClusterRoot<PageRec>,
  from: number,
  to: number,
) {
  if (to >= from && rootBlends(root))
    eachEntry(
      rt.blendState,
      rt.blendState.occlusionMoved,
      root.packedBase ?? -1,
      from,
      to,
      extendSpan,
    )
}
