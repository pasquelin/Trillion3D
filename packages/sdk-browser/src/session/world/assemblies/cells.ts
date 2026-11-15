/**
 * WHAT JOINS A RUN-TIME ASSEMBLY, AND WHERE: the groups placements are merged within, and the cells
 * of space each group is cut into.
 *
 * A placement joins when the resource it draws kept its roots — a static surface cut with its levels
 * (`../cuts.ts`, `RootTriangles`) — and nothing moves its vertices after the cut (waves); it is
 * merged with the placements that wear the same surface: the same material entry, the same
 * attributes, the same sides, the same casting, far field and switches (`assemblyGroup`) — a body the
 * simulation moves and a surface left out of the shadow maps excepted. A group is cut into cubic cells of one side
 * (`cellSide`), measured from its quiet placements when first placed and again once it holds four
 * times more: a placement that comes, goes or moves changes its cell alone. A cell holds about
 * `CELL_PLACEMENTS` placements, few enough that one page worker merges it in a second or two.
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { RootTriangles } from '../../../../../sdk-core/src/page/taskContracts.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import { offsetSwitchesSet } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { Batch } from '../batches.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import type { Merged } from './merged.ts'
import type { Waiting } from './waiting.ts'
import { BOX_VALUES, boxEmpty, boxExpandByPoint } from '../../../../../math/src/geometry/box.ts'
import { holdsNode } from '../../../../../sdk-core/src/world/material/graph/calls.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { hasBody } from '../../../physics/bodies/bodied.ts'

/** A cell of a group: its placements, when it last changed and its version, its merge. */
export type Cell = {
  key: string
  members: Set<Mesh>
  changed: number
  version: number
  /** The version a page worker is merging, none while none is. */
  merging?: number
  merged?: Merged
  /** The version given up at — a merge refused, a merged mesh that never drew —, merged no more. */
  given?: number
  /** The version the merge refused by name (`INVALID_ASSEMBLY`): a session opened anew does not ask
   *  it again. */
  refused?: number
  /** Whether a merge of it ever landed: a placement that changes in place in it from then on is
   *  volatile (`assemblyState.ts`, `leftAside`, `placedAside`). */
  landed?: boolean
  /** The box of its placements in the world and the version it was measured at, and its rank by
   *  distance from the view, the lower merged first (`ahead.ts`). */
  box?: Float64Array
  boxed?: number
  rank?: number
}
/** A group: its key, its cells' side, the placements it was sized from, those it holds, its cells
 *  and the placements still to place, in the order they joined. */
export type Group = {
  key: string
  side: number
  /** The corner its cells are laid from: the least of its placements' coordinates when sized. */
  corner: readonly [number, number, number]
  sizedFrom: number
  count: number
  cells: Map<string, Cell>
  unplaced: Waiting
}
/** A placement of a group: the batch it joined from, `at` the last time it moved or joined, `moved`
 *  once it only waited again since it last read its group (`assemblies.ts`), `changing` when it
 *  joined by a change in place — shown, given another material, switches or casting —, `world` its
 *  world's version (`_worldVersion`) when placed, `cell` once placed, and, none set, its neighbours
 *  among those its group has waiting (`Waiting`). */
export type Joined = {
  mesh: Mesh
  group: Group
  batch: Batch
  at: number
  moved: boolean
  changing: boolean
  world: number
  cell: Cell | undefined
  before: Joined | null
  after: Joined | null
}

/** The placements a cell is sized for. */
const CELL_PLACEMENTS = 256
/** The most triangles the roots of a part may hold: eight clusters' worth, so that a cell's request
 *  stays about the size of a few meshes, not 256 whole ones (a mesh whose levels stall). */
const ROOT_TRIANGLES_MAX = 1024

/** The attributes `roots` carry, as a key: what every part of one assembly must carry alike. */
const layoutOf = ({ drawn }: RootTriangles) =>
  `${+(drawn.normals.length > 0)}${+!!drawn.uvs}${+!!drawn.colors}`

/** Whether the material of `batch` reads where its object stands (`objectPosition`): a merged mesh
 *  stands at its cell's origin, not where each placement does. */
const readsObject = (batch: Batch) => {
  const graph = batch.entry.material.graph
  return !!graph && holdsNode(graph, 'objectPosition')
}

/** The switches that keep a mesh apart (`assemblyGroup`). */
const OWN_SWITCHES = [
  'shadowCapsules',
  'firstPerson',
  'firstPersonWorldSpaceRepresentation',
  'ownerNoSee',
  'onlyOwnerSee',
] as const

/** None stands apart. */
const NONE_APART: ReadonlySet<Object3D> = new Set()

/** Whether `mesh` or a node above it is a body the simulation moves (`hasBody`, not static: a
 *  raft's mast and flag), or stands `apart` — an object the world names one by one (an outline's,
 *  a camera's hidden or only shown one), whose pixels must be its own placements'. */
function standsApart(mesh: Mesh, apart: ReadonlySet<Object3D>) {
  for (let node: Object3D | null = mesh; node; node = node.parent)
    if ((hasBody(node) && node.physics.type !== 'static') || apart.has(node)) return true
  return false
}

/** The group `mesh`, seated in `batch`, is merged within, or null when it joins no assembly. */
export function assemblyGroup(
  mesh: Mesh,
  batch: Batch,
  apart: ReadonlySet<Object3D> = NONE_APART,
): string | null {
  const roots = batch.cut.runtime.roots
  if (
    !roots ||
    roots.drawn.indices.length > ROOT_TRIANGLES_MAX * 3 ||
    batch.cut.dynamic ||
    mesh.waves ||
    mesh.skeleton ||
    isInstancedNode(mesh) ||
    readsObject(batch)
  )
    return null
  // A body the simulation moves writes its row itself, and carries its children: no move would undo
  // their cell. A surface left out of the shadow maps casts as its mesh's other primitives say, which
  // a merged mesh has none of.
  if (standsApart(mesh, apart) || mesh.castsShadowMaps === false) return null
  // Its switches, which its merged mesh wears for all (`castAs`) — but those that make it apart:
  // capsules follow a body of its own, and its owner's view draws or skips it alone by its own root.
  const switches = offsetSwitchesSet(mesh)
  if (OWN_SWITCHES.some((name) => switches[name])) return null
  return `${batch.entry.id}|${+batch.twoSided}|${nodeCasting(mesh)}|${layoutOf(roots)}|${+mesh.farField}|${JSON.stringify(switches)}`
}

/** Where `mesh` stands: its world matrix's translation. */
export const standsAt = (mesh: Mesh) => {
  const e = mesh.matrixWorld.elements
  return [e[12], e[13], e[14]] as const
}

/** A group's grid, from the box of `points`: the side of a cell of `CELL_PLACEMENTS` of `count`
 *  placements spread evenly over the axes the box spans — a field spans two, a row of lamps one —,
 *  never zero, and the corner its cells are laid from, the box's least. */
export function cellGrid(
  points: readonly (readonly [number, number, number])[],
  count = points.length,
) {
  const box = new Float64Array(BOX_VALUES)
  boxEmpty(box, 0)
  for (const [x, y, z] of points) boxExpandByPoint(box, 0, x, y, z)
  const spans = [0, 1, 2].map((a) => box[3 + a] - box[a])
  const widest = maxOf(spans)
  if (!(widest > 0))
    return { side: 1, corner: (points[0] ?? [0, 0, 0]) as readonly [number, number, number] }
  const spanned = spans.filter((span) => span > widest * 0.01)
  const cells = Math.max(1, count / CELL_PLACEMENTS)
  const volume = spanned.reduce((product, span) => product * span, 1)
  const corner = [box[0], box[1], box[2]] as const
  // A hair wider than the span over the cells: a placement on the box's far face falls in the last
  // cell, not alone in one past it.
  return { side: (volume / cells) ** (1 / spanned.length) * (1 + 1e-9), corner }
}

/** The cell of `side`, laid from `corner`, that holds the point `p`, as a key: an axis the points
 *  barely span stays one layer of cells. */
export const cellOf = (
  p: readonly [number, number, number],
  side: number,
  corner: readonly [number, number, number],
) => p.map((v, a) => Math.floor((v - corner[a]) / side)).join(',')
