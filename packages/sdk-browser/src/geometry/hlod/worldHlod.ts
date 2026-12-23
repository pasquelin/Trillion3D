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

import {
  CULL_CHILD_COUNT,
  CULL_FIRST_CHILD,
  CULL_FIRST_PAGE,
  CULL_PAGE_COUNT,
  type ActorShape,
  type DagRoot,
} from '../dag/types.ts'
import type { WorldChain } from '../dag/worlds/worldLinks.ts'
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import {
  CELL_CLUSTER,
  CELL_GROUP,
  cutWorldRoots,
  type WorldRootsCell,
} from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import { CULLING_STRIDE } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import { groupIndex, type GroupLinks } from '../selection/structure.ts'
import { cullingNodesIn } from '../selection/helpers.ts'
import { cullingLinks, type CullingLinks } from '../cut/links.ts'
import type { worldRootPages } from './worldRootPages.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import type { IndexedWorld, WorldHeads } from './worldHeads.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** The actor of an HLOD cell as the one cut reads it: its cell, how many clusters it has, and what
 *  its `DagRoot`s share. A world has tens of thousands of small actors: nothing else is held of
 *  one, its clusters read where its world's columns lie (`WorldDag.recordsOf`). */
export type WorldActorDag = {
  hlod: NonNullable<DagRoot['hlod']>
  clusters: number
  /** The six bounds of what stands in its cell. */
  content: Float64Array
} & Partial<ActorShape>

/** The world's HLOD: the chain of its cells and the actor of each cell that has clusters, by
 *  ascending cell. */
export type WorldDag = {
  chain: Omit<WorldChain, 'instances'>
  actors: readonly WorldActorDag[]
  /** The records of an HLOD cell, views of its world's columns made at each call. */
  recordsOf(cell: number): WorldRootsCell
  /** The clusters of an actor as `worldRootPages` names them, made at each call. */
  pagesOf(hlod: WorldActorDag['hlod']): ReturnType<typeof worldRootPages>
  /** What the records of a cell's actor are to the cut, of a world whose records come with its cells. */
  shapeOf?(cell: number): ActorShape
  /** And whether they are in. */
  headIn?(cell: number): boolean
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
    actors: WorldActorDag[] = [],
    { make } = createActors()
  for (let cell = 0; cell < cells.count; cell++) {
    const records = cells.at(cell),
      { count } = records.clusters,
      hlod = { cell, layer: actorLevel[cell] }
    if (count)
      actors.push({
        hlod,
        clusters: count,
        content: contentOf(table, cell),
        ...make(cell, records),
      })
  }
  return {
    chain: { parent, layer: level, actor, rows: table.rows.count },
    actors,
    recordsOf: cells.at,
    pagesOf: ({ cell, layer }) => pagesOf(cells.at(cell), url, layer),
  }
}

/** The bounds of what stands in cell `cell`. */
const contentOf = ({ chain }: WorldRoots, cell: number) =>
  chain.content.subarray(BOX_VALUES * cell, BOX_VALUES * (cell + 1))

/** The world's HLOD of an indexed world (`worldIndexed.ts`): every actor its cells' entries name, the
 *  records of each read while its cell's head is in. A chain of no cell switches
 *  nothing: none. */
export function indexedWorldDag(
  { table, entries, url }: Pick<IndexedWorld, 'table' | 'entries' | 'url'>,
  heads: Pick<WorldHeads, 'at' | 'onDrop'>,
  pagesOf: typeof worldRootPages,
) {
  if (!entries.length) return undefined
  const { parent, level, actorLevel, actor } = table.chain,
    { make, drop } = createActors(),
    actors: WorldActorDag[] = []
  heads.onDrop(drop)
  for (const { cell, clusters, nodes } of entries)
    if (clusters) {
      const hlod = { cell, layer: actorLevel[cell], late: { nodes } }
      actors.push({ hlod, clusters, content: contentOf(table, cell) })
    }
  const recordsOf = (cell: number) => {
    const records = heads.at(cell)
    if (!records) throw new Error(`HLOD cell ${cell}: its head is not in`)
    return records
  }
  return {
    chain: { parent, layer: level, actor, rows: table.rows.count },
    actors,
    recordsOf,
    pagesOf: ({ cell, layer }: WorldActorDag['hlod']) => pagesOf(recordsOf(cell), url, layer),
    shapeOf: (cell: number) => make(cell, recordsOf(cell)),
    headIn: (cell: number) => heads.at(cell) !== undefined,
  } satisfies WorldDag
}

/** Makes the actors of one world, each of an HLOD cell's records, its hierarchy where it lies in its
 *  world's column. What only names nodes and clusters by rank — the hierarchy's links, the groups'
 *  — is made once per shape, by which the few shapes of a world's many small actors are shared; a shape
 *  goes with the last cell that has it (`drop`). */
function createActors() {
  type Shape = Pick<ActorShape, 'structure'> & { links: CullingLinks; cells: Set<number> }
  const shapes = new Map<string, Shape>(),
    keyOf = new Map<number, string>()
  const make = (cell: number, records: WorldRootsCell): ActorShape => {
    const { count, measures } = records.clusters,
      roots: number[] = []
    if (!records.nodes.length) throw new Error('WORLD_CULLING_MISSING')
    // The clusters nothing replaces are the structure's roots.
    for (let rank = 0; rank < count; rank++)
      if (Number.isNaN(measures[CELL_CLUSTER.measures * rank + CELL_CLUSTER.parentError]))
        roots.push(rank)
    const { nodes, stride } = cullingNodesIn(records.nodes, CULLING_STRIDE, count),
      groups = actorGroups(groupsOf(records), roots, count)
    const key = shapeKey(count, { nodes, stride }, roots, groups)
    const { structure, links, cells } = entryOf(shapes, key, () => ({
      structure: groupIndex(groups, roots, count),
      links: cullingLinks({ nodes, stride }, count),
      cells: new Set<number>(),
    }))
    cells.add(cell)
    keyOf.set(cell, key)
    return { structure, culling: { nodes, stride, links } }
  }
  /** `cell`'s records are gone: its shape too when no other cell has it. */
  const drop = (cell: number) => {
    const key = keyOf.get(cell),
      cells = key === undefined ? undefined : shapes.get(key)?.cells
    if (!cells) return
    keyOf.delete(cell)
    cells.delete(cell)
    if (!cells.size) shapes.delete(key!)
  }
  return { make, drop }
}

/** Every rank an actor's hierarchy and groups name: two actors of one key link their nodes and
 *  clusters alike. */
function shapeKey(
  count: number,
  { nodes, stride }: { nodes: Float64Array; stride: number },
  roots: readonly number[],
  groups: readonly GroupLinks[],
) {
  const links: number[] = []
  for (let at = 0; at < nodes.length; at += stride)
    links.push(
      nodes[at + CULL_FIRST_CHILD],
      nodes[at + CULL_CHILD_COUNT],
      nodes[at + CULL_FIRST_PAGE],
      nodes[at + CULL_PAGE_COUNT],
    )
  const named = groups.map(({ children, outputs }) => `${children}>${outputs}`)
  return [count, links, roots, ...named].join(';')
}

/** The links of the groups of a cell's records (`CELL_GROUP`). */
function groupsOf({ groups: { count, words, members } }: WorldRootsCell) {
  const G = CELL_GROUP
  return Array.from({ length: count }, (_, group): GroupLinks => {
    const list = (at: number) => {
      const first = words[G.words * group + at]
      return Array.from(members.subarray(first, first + words[G.words * group + at + 1]))
    }
    return { children: list(G.children), outputs: list(G.outputs) }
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
 * did once its group is ready, its own error alone. `count`: how many clusters the actor has.
 */
function actorGroups(
  groups: readonly GroupLinks[],
  roots: readonly number[],
  count: number,
): GroupLinks[] {
  const owned = new Uint8Array(count),
    produced = new Uint8Array(count)
  for (const group of groups) {
    for (const child of group.children) owned[child] = 1
    for (const output of group.outputs) produced[output] = 1
  }
  const isTop = ({ outputs }: GroupLinks) => outputs.length > 0 && outputs.every((at) => !owned[at])
  const kept = groups.filter((group) => !isTop(group)),
    top = groups.filter(isTop),
    alone = roots.filter((root) => !produced[root])
  if (top.length + alone.length < 2) return [...kept, ...top]
  const children = top.flatMap((group) => group.children),
    outputs = [...top.flatMap((group) => group.outputs), ...alone]
  return [...kept, { children, outputs }]
}
