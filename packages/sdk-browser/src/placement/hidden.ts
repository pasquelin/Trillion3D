import type { ClusterRoot } from '../geometry/selection/types.ts'
import { rootWritten } from '../geometry/selection/rootsRevision.ts'
import { rowParked, type PlacementOf, type PlacementRows } from './rows/rows.ts'
import {
  HIDDEN_SHADOW_ROOT,
  markCasting,
  nodeCasting,
  SHADOWLESS_ROOT,
} from '../visibility/shader/castingMark.ts'
import { rootedUnder } from '../scene/host/world/rooted.ts'
import type { ViewHidden } from '../frame/render/viewHidden.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'

/** A see-through draw — a blend item — as visibility reads it: hidden with its source node, or
 *  parked with its row, or for good once a class move replaced its generation (`retired`). Whether
 *  its row's HLOD 0 cell draws its placements is read on the GPU, from the very state word the
 *  descent gates an opaque placement by (`../blend/verdict/verdictWgsl.ts`): every primitive of a
 *  source shows and hides with its cell, a blended one too. */
export type SeeThrough = {
  hidden?: boolean
  retired?: boolean
  readonly placement?: PlacementOf
}

/** True when `entry` is not drawn as the host sees it: its source node is hidden or its row
 *  parked — or its generation retired (`./append/classMoveSettle.ts`). */
export const notDrawn = (entry: SeeThrough) =>
  !!entry.retired || !!entry.hidden || rowParked(entry.placement)

/** The node a page list draws, the first part of `rootSource`: its first page's mesh. */
export const pagesNode = <T extends { drawSource?: { node?: Object3D } }>(pages: readonly T[]) =>
  pages[0]?.drawSource?.node

/** The meshes the rows of `rows` belong to, the second part of `rootSource`: one read of them
 *  serves every row of the table (`rowSourceAt`). */
export const rowSources = (rows: PlacementRows) => rows.sources

/** The mesh row `index` belongs to among `sources` (`rowSources`), the third part of `rootSource`:
 *  a row past them or of no mesh belongs to none. */
export const rowSourceAt = (sources: PlacementRows['sources'], index: number) =>
  sources?.[index] ?? undefined

/** The scene node a root draws: its first page's mesh (`pagesNode`), or, for a root an instance
 *  row places — a world's batch, a loaded model's mesh —, the mesh that row belongs to
 *  (`rowSourceAt` in `rowSources`). The three parts are written only here; this function and the
 *  far-field walk (`readFarField`, `../frame/render/primeFarField.ts`) each assemble them, in the
 *  same order: the walk reads a page list's node and a table's sources once a run of roots on them,
 *  a row's mesh at each root. The readers the row itself follows — its pose, its flag, its shadow
 *  bit, written by its owner (`followPlacementRows`) — pass row roots by (`root.placement`). */
export const rootSource = <T extends { drawSource?: { node?: Object3D } }>(
  root: ClusterRoot<T>,
): Object3D | undefined =>
  pagesNode(root.pages) ??
  (root.placement && rowSourceAt(rowSources(root.placement.rows), root.placement.index))

/** Whether a root hidden by its source still casts its shadow: its object says so (`castHiddenShadow`)
 *  and casts at all. The views do not draw it (`hiddenFromViews`); the shadow maps do. */
export const castsWhileHidden = (root: { mark?: number }) =>
  ((root.mark ?? 0) & (HIDDEN_SHADOW_ROOT | SHADOWLESS_ROOT)) === HIDDEN_SHADOW_ROOT

/** Root `root` (rank `rank`) parked as the one rule says — its generation retired by a class move,
 *  its source hidden and not casting while hidden, or its row parked —, `flip` hearing it when that
 *  flipped or when its shadow bit did (`cast`). The views hear it too (`views`): whether it is
 *  hidden and casts, and whether it stands for a first-person object. Whether it flipped. */
export function settleRoot<T>(
  root: ClusterRoot<T>,
  rank: number,
  flip?: (rank: number, root: ClusterRoot<T>) => void,
  cast = false,
  views?: ViewHidden,
) {
  views?.note(rank, root)
  const parked =
      !!root.retired || (!!root.hidden && !castsWhileHidden(root)) || rowParked(root.placement),
    flipped = parked !== !!root.parked
  if (!flipped && !cast) return false
  root.parked = parked
  rootWritten(rank)
  flip?.(rank, root)
  return flipped
}

/** The node a see-through draw comes from. */
export const blendSource = (item: { drawSource?: { node?: Object3D } }) => item.drawSource?.node

/** The node that draws a see-through item: its source, or the node its row belongs to (`PlacementRows.sources`). */
export const blendNodeOf = (item: {
  drawSource?: { node?: Object3D }
  placement?: PlacementOf
}): Object3D | undefined =>
  blendSource(item) ?? item.placement?.rows.sources?.[item.placement.index] ?? undefined

/** The entries to read of a list, `ranks[0 .. count)`: those under the nodes the host flipped. */
export type Subset = { readonly ranks: ArrayLike<number>; readonly count: number }

/**
 * Sets `hidden` on each entry from its source node's chain, and hands each entry that flipped to
 * `flipped`. Consecutive entries of one source share one walk.
 */
function followHidden<E extends { hidden?: boolean }>(
  entries: readonly E[],
  sourceOf: (entry: E) => Object3D | undefined,
  flipped: (entry: E, rank: number) => void,
  subset?: Subset,
) {
  let last: Object3D | undefined,
    lastHidden = false
  const ranks = subset?.ranks,
    count = subset ? subset.count : entries.length
  for (let k = 0; k < count; k++) {
    const rank = ranks ? ranks[k] : k,
      entry = entries[rank],
      source = sourceOf(entry)
    if (!source) continue
    if (source !== last) {
      last = source
      lastHidden = !rootedUnder(source, null, true)
    }
    if (lastHidden === !!entry.hidden) continue
    entry.hidden = lastHidden
    rootWritten(rank)
    flipped(entry, rank)
  }
}

/**
 * Brings the roots and the see-through draws level with the visibility the host wrote on the
 * source graph. A root whose source node, or one of its ancestors, is hidden is parked as a parked
 * row is — every cut, the light cuts included, skips it, its tables stay —, and taken back once
 * shown again, unless its row is parked. A root placed at its own node's world casts as its mesh
 * says (`nodeCasting`, its marks); a row says for its own (`followPlacementRows`). `flip`
 * hears the rank of each root that flipped. A see-through draw of a hidden node takes `hidden`,
 * which its selection reads (`notDrawn`), and `seeThrough.flipped` hears it and its rank. Read once
 * per scene revision, never per frame. `under`, when given, names the roots and the see-through draws to read — those
 * under the nodes the host flipped —, the others standing as they are.
 */
export function followHostVisibility<
  T extends { drawSource?: { node?: Object3D } },
  S extends SeeThrough,
>(
  roots: readonly ClusterRoot<T>[],
  seeThrough: {
    entries: readonly S[]
    sourceOf: (entry: S) => Object3D | undefined
    flipped?: (entry: S, rank: number) => void
  },
  flip?: (rank: number, root: ClusterRoot<T>) => void,
  under?: { roots: Subset; seeThrough: Subset },
  views?: ViewHidden,
) {
  followHidden(
    roots,
    // A row root is hidden as its row is: its owner writes the row's flag (`followPlacementRows`).
    (root) => (root.placement ? undefined : rootSource(root)),
    (root, rank) => settleRoot(root, rank, flip, false, views),
    under?.roots,
  )
  const ranks = under?.roots.ranks,
    count = under ? under.roots.count : roots.length
  for (let k = 0; k < count; k++) {
    const rank = ranks ? ranks[k] : k,
      root = roots[rank],
      node = rootSource(root)
    if (root.placement || !node || !markCasting(root, nodeCasting(node), rank)) continue
    // Its mark changed: it may now park or not while hidden.
    settleRoot(root, rank, flip, true, views)
  }
  followHidden(
    seeThrough.entries,
    seeThrough.sourceOf,
    (entry, rank) => seeThrough.flipped?.(entry, rank),
    under?.seeThrough,
  )
}
