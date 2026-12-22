/**
 * THE WORLD'S HLOD AS THE ONE CUT READS IT.
 *
 * The cook builds each HLOD cell's actor of the next layer up to its chain's top, one mesh per cell
 * and material (`world-roots.dag`, docs/FORMAT.md, World HLOD). An actor is a placement like any
 * object: this module turns each cell's own records (`cutWorldRoots`) into the engine's own shape —
 * a `DagRoot`'s pages, `ClusterStructureIndex` and culling hierarchy — so the existing cut
 * (`geometry/cut/rule.ts`, the selection shader `geometry/dag/shader/shader.ts`) cuts it as any
 * primitive, its placement drawn while its HLOD cell draws its actor
 * (`geometry/dag/worlds/worldLinks.ts`): no second selection path and no second BVH (rule 7), its
 * hierarchy the cook's. Beside the actors, the chain of the cells, whose switch the cut follows: a
 * cell whose actor is all rows, or that has none, is in it without a `DagRoot`.
 *
 * An actor built without a cluster DAG — a merged, approximated or simplified mesh by default —
 * is its level 0 alone: every cluster a root, no group, every error 0. It is drawn as a plain mesh
 * is, whole at every distance: `actorGroups` joins its roots into one group, so none is drawn while
 * another is not resident and the cut finds nothing to refine in them.
 *
 * The world pages are world-space geometry (`worldRootsPage`): the root's world matrix is the
 * identity, and the pages' `min`/`max`/`sphere` are their own world-space bounds.
 */

import type { DagRoot } from '../dag/types.ts'
import type { WorldChain } from '../dag/worlds/worldLinks.ts'
import type { ClusterGroup } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { WorldRoots, WorldRootsBundle } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import {
  CELL_GROUP,
  cutWorldRoots,
  type WorldRootsCell,
} from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import { CULLING_STRIDE } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import { structureIndex } from '../selection/structure.ts'
import { cullingNodes } from '../selection/helpers.ts'
import { cullingLinks } from '../cut/links.ts'
import type { worldRootPages } from './worldRootPages.ts'
import { sphereUnion } from '../../../../math/src/geometry/sphere.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** An actor's clusters as `worldRootPages` names them: what the cut projects, the primitive each
 *  wears, its page and that page's facts. */
type WorldPages = ReturnType<typeof worldRootPages>['pages']

/** The actor of an HLOD cell as the one cut reads it: what its `DagRoot`s share, the roots each
 *  bundle of the world's table holds for the cell (`held`), each rank's bundle among the cell's
 *  own, and what each of these is installed after. */
export type WorldActorDag = {
  hlod: NonNullable<DagRoot['hlod']>
  pages: WorldPages
  structure: DagRoot['structure']
  /** Its hierarchy with the bounds and links made once: every reader takes them. */
  culling: Required<NonNullable<DagRoot['culling']>>
  held: ReadonlyMap<number, readonly number[]>
  bundleOf: Int32Array
  bundles: readonly Pick<WorldRootsBundle, 'dependencies'>[]
}

/** The world's HLOD: the chain of its cells and the actor of each cell that has clusters, by
 *  ascending cell. */
export type WorldDag = {
  chain: Omit<WorldChain, 'instances'>
  actors: readonly WorldActorDag[]
}

/** The world's HLOD of `table`, its binary at the resolved `url` — which every page address starts
 *  with: two worlds' pages never share one (`geometryPageAddress`) —, its actors cut out of `dag`,
 *  the bytes of its `world-roots.dag`. A chain of no cell switches nothing: none. */
export function worldRootDag(
  table: WorldRoots,
  url: string,
  dag: Uint8Array,
  pagesOf: typeof worldRootPages,
): WorldDag | undefined {
  const { parent, level, actorLevel, actor } = table.chain
  if (!parent.length) return undefined
  const cells = cutWorldRoots(table, dag),
    actors: WorldActorDag[] = []
  for (let cell = 0; cell < cells.count; cell++) {
    const records = cells.at(cell)
    if (records.clusters.count) actors.push(actorDag(cell, records, url, actorLevel[cell], pagesOf))
  }
  return { chain: { parent, layer: level, actor, rows: table.rows.count }, actors }
}

/** The actor of cell `cell`, its records `records`. The clusters nothing replaces are the
 *  structure's roots; each lies in one of its actor's root pages — its roots, then its coarsest
 *  groups whole, the pages its cell lists —, whose every cluster is `held` by that bundle, its
 *  `holder`, resident while its HLOD cell holds it
 *  (`../../../../asset-compiler-rust/src/hlod/chain/bundles.rs`). */
function actorDag(
  cell: number,
  records: WorldRootsCell,
  url: string,
  layer: number,
  pagesOf: typeof worldRootPages,
): WorldActorDag {
  const { roots, held, pages, bundleOf } = pagesOf(records, url, layer)
  const groups = actorGroups(groupsOf(records), roots, pages)
  const nodes = cullingNodes(
    {
      stride: CULLING_STRIDE,
      count: records.nodes.length / CULLING_STRIDE,
      nodes: Array.from(records.nodes),
    },
    pages.length,
  )
  if (!nodes) throw new Error('WORLD_CULLING_MISSING')
  return {
    hlod: { cell, layer },
    pages,
    structure: structureIndex({ version: 1, roots, groups }, pages.length),
    culling: { ...nodes, links: cullingLinks(nodes, pages.length) },
    held,
    bundleOf,
    bundles: records.bundles,
  }
}

/** The groups of a cell's records (`CELL_GROUP`). */
function groupsOf({ groups: { count, words, measures, members } }: WorldRootsCell) {
  const G = CELL_GROUP
  return Array.from({ length: count }, (_, group): ClusterGroup => {
    const word = G.words * group,
      from = G.measures * group,
      list = (at: number) => {
        const first = words[word + at]
        return Array.from(members.subarray(first, first + words[word + at + 1]))
      }
    return {
      level: words[word + G.level],
      error: measures[from + G.error],
      sphere: Array.from(measures.subarray(from + G.sphere, from + G.sphere + 4)),
      children: list(G.children),
      outputs: list(G.outputs),
    }
  })
}

/**
 * An actor's `groups` with its roots made the outputs of ONE group, behind the others: the groups
 * whose outputs are all roots — the top of each DAG it holds, one a section — joined, and a root no
 * group produced — a section of one cluster — given to it as an output. A root a group outputs
 * beside clusters a coarser group replaces — a group the build stalled above — keeps its group: its
 * members are its replacement, which another group's readiness would misname. The roots of one actor
 * then stand in together and refine together (`../cut/readiness.ts`, `rootCounts`): none is drawn
 * while another is not resident, whatever its surface. A blended section's page is resident with its
 * bytes, an opaque one's only once it also holds a row (`../rows/slotOps.ts`): apart, a curtain wall
 * would be drawn before the core it wraps. Each root and each member keeps its own error, so each
 * still switches at its own threshold (`../cut/rule.ts`); a root no group produced draws as it
 * did once its group is ready, its own error alone.
 */
function actorGroups(
  groups: readonly ClusterGroup[],
  roots: readonly number[],
  pages: WorldPages,
): ClusterGroup[] {
  const owned = new Uint8Array(pages.length),
    produced = new Uint8Array(pages.length)
  for (const group of groups) {
    for (const child of group.children) owned[child] = 1
    for (const output of group.outputs) produced[output] = 1
  }
  const isTop = ({ outputs }: ClusterGroup) =>
    outputs.length > 0 && outputs.every((at) => !owned[at])
  const kept = groups.filter((group) => !isTop(group)),
    top = groups.filter(isTop),
    alone = roots.filter((root) => !produced[root])
  if (top.length + alone.length < 2) return [...kept, ...top]
  return [...kept, joined(top, alone, pages)]
}

/** One group of the groups `top` and the roots `alone`: the groups' members, their outputs and the
 *  roots, the largest error and level, the ball around every group's and root's. */
function joined(top: readonly ClusterGroup[], alone: readonly number[], pages: WorldPages) {
  const sphere = new Float64Array([0, 0, 0, -1])
  for (const group of top) sphereUnion(sphere, 0, group.sphere, 0)
  for (const root of alone) sphereUnion(sphere, 0, pages[root].sphere, 0)
  return {
    level: Math.max(0, maxOf(top.map((group) => group.level))),
    error: Math.max(0, maxOf(top.map((group) => group.error))),
    sphere: Array.from(sphere),
    children: top.flatMap((group) => group.children),
    outputs: [...top.flatMap((group) => group.outputs), ...alone],
  } satisfies ClusterGroup
}
