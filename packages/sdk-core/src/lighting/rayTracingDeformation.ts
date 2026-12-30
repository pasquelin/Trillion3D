import { RAY_TRACING_TRIANGLE_AT } from '../contracts/rayTracingAbi.ts'
import { RAY_TRACING_TRIANGLE_WORDS as TRIANGLE_WORDS } from './rayTracingFile.ts'
import type { DrawnDeformation } from '../world/geometry/drawnDeformation.ts'
import {
  DEFORMATION_MOVE_WORDS,
  DEFORMATION_VERTEX,
  deformationVertexWords,
  jointBallsOf,
  nodeSetsOf,
  NODE_SET_AT,
  NODE_SETS_MOST,
  type TreeNodeSpan,
} from './rayTracingDeformationNodes.ts'

export { DEFORMATION_MOVE_WORDS, DEFORMATION_VERTEX }

/**
 * HOW THE TRIANGLES OF A TREE DEFORM: the tree of a mesh that deforms (a skin, morph targets) is built over its rest pose, and each
 * corner of its triangles names what moves it, so that a ray's walk can deform the triangles it meets. One run of words (`words`):
 * - the corners, three a triangle in the order the leaves hold the triangles (`RayTracingTree.triangles`), each its vertex;
 * - from `verticesAt`, the vertices, `deformationVertexWords` each: the joints that skin it (`influences` `u32`), their weights
 *   (`influences` `f32`), then, where the mesh has targets, the first of its moves and how many;
 * - from `movesAt`, the moves, `DEFORMATION_MOVE_WORDS` each: a target and its displacement of the vertex (three `f32`, metres) — only
 *   those that move it: a face's blend shapes move a few vertices each, so a vertex lists only its own;
 * - from `nodesAt`, the nodes of the tree, a word each: the rank of its set.
 * They take at most `deformationWords`: past `RAY_TRACING_DEFORMATION_BUDGET` bytes a mesh gets no tree (`deformationFits`), never one that
 * takes the rays from the whole scene (`tracedRaysFit`). Beside them, on the CPU alone, the sets the nodes share (`nodeSets`)
 * and each joint's ball at rest (`balls`), what each pose measures how far it moves the triangles under each node by
 * (`sceneTraceReaches.ts`).
 */
export interface RayTracingDeformation {
  /** The joints that skin a vertex, 0 for a mesh without a skin. */
  readonly influences: number
  /** The morph targets, 0 for a mesh without them. */
  readonly targets: number
  /** Where the vertices begin in `words`. */
  readonly verticesAt: number
  /** Where the moves begin in `words`. */
  readonly movesAt: number
  /** Where the nodes' words begin in `words`. */
  readonly nodesAt: number
  /** The corners, the vertices, the moves, then the nodes: the scene trace's table holds them. */
  readonly words: Uint32Array
  /** The sets the nodes of the tree share, `NODE_SETS_MOST` at most: the floats a pose writes of how far it moves them. */
  readonly sets: number
  /** Those sets, on the CPU (`nodeSetsOf`, `rayTracingDeformationNodes.ts`): the joints and the largest moves under their nodes. */
  readonly nodeSets: Uint32Array
  /** The ball at rest of the vertices each joint weighs, `[x, y, z, radius]` (`jointBallsOf`): what the pose's reach of each joint is
   *  measured on, on the CPU; not in the scene trace's table. */
  readonly balls: Float32Array
}

/** The words of a deformation of `triangles` triangles over `vertices` vertices, `influences` joints a vertex, `targets` targets and
 *  `moves` moves, at most: four a triangle (its corners, and a node: a tree has no more nodes than triangles), a vertex's
 *  (`deformationVertexWords`), four a move.
 *  @internal Read by rayTracingDeformation.test.ts. */
export const deformationWords = (
  triangles: number,
  vertices: number,
  influences: number,
  targets: number,
  moves: number,
) =>
  4 * triangles +
  vertices * deformationVertexWords(influences, targets) +
  DEFORMATION_MOVE_WORDS * moves

/** The most bytes a mesh's deformation takes: its words in the scene trace's table and its nodes' sets on the CPU
 *  (`deformationSize`, asked before any tree is built). Past it, the mesh gets no ray tree, and is said (`PageCutPayload.deformedTreeRefused`). */
export const RAY_TRACING_DEFORMATION_BUDGET = 16 * 2 ** 20

/** The words before a record's part in a scene's deformation table (`sceneDeformations`), by name: its `influences`, its `targets`,
 *  where its vertices, its moves and its nodes begin in its words. */
export const DEFORMATION_HEAD_AT = {
  influences: 0,
  targets: 1,
  verticesAt: 2,
  movesAt: 3,
  nodesAt: 4,
} as const
/** The words of that head. */
export const DEFORMATION_HEAD_WORDS = Object.keys(DEFORMATION_HEAD_AT).length

/**
 * The deformation table of a scene of `records` records (`RayTracing.deformations`), `deformed` naming each record that deforms and
 * its tree's deformation: a word for each record — where its own part begins in the table, zero for a record that does not deform —,
 * then each part: its head (`DEFORMATION_HEAD_WORDS`), then its words (`RayTracingDeformation.words`), the corners three a triangle
 * from the record's first. None where no record deforms.
 */
export function sceneDeformations(
  records: number,
  deformed: readonly { readonly record: number; readonly deformation: RayTracingDeformation }[],
): Uint32Array | undefined {
  if (!deformed.length) return undefined
  let words = records
  for (const { deformation } of deformed) words += DEFORMATION_HEAD_WORDS + deformation.words.length
  const table = new Uint32Array(words)
  let at = records
  for (const { record, deformation } of deformed) {
    const { influences, targets, verticesAt, movesAt, nodesAt } = deformation
    const H = DEFORMATION_HEAD_AT
    table[record] = at
    table[at + H.influences] = influences
    table[at + H.targets] = targets
    table[at + H.verticesAt] = verticesAt
    table[at + H.movesAt] = movesAt
    table[at + H.nodesAt] = nodesAt
    table.set(deformation.words, at + DEFORMATION_HEAD_WORDS)
    at += DEFORMATION_HEAD_WORDS + deformation.words.length
  }
  return table
}

/** The lists of a deformation that has none. */
const NO_FLOATS = new Float32Array(0)

/** Whether target `move` moves vertex `vertex`. */
const moves = (move: { positions: Float32Array }, vertex: number) =>
  move.positions[3 * vertex] !== 0 ||
  move.positions[3 * vertex + 1] !== 0 ||
  move.positions[3 * vertex + 2] !== 0

/** The joints a vertex of `deformation` has, 0 for none, and its targets. */
function shapeOf(deformation: DrawnDeformation) {
  const influences = deformation.joints && deformation.weights ? (deformation.influences ?? 4) : 0
  return { influences, targets: deformation.targets.length }
}

/** The moves of the first `vertices` vertices `deformation`'s targets make: a target's of a vertex it moves. */
function movesOf(deformation: DrawnDeformation, vertices: number) {
  let count = 0
  for (const move of deformation.targets)
    for (let v = 0; v < vertices; v++) if (moves(move, v)) count++
  return count
}

/** The joints the weights of `deformation` may name: its skeleton's, every one named where none is known. */
function jointsOf({ joints = NO_FLOATS, skinJoints }: DrawnDeformation) {
  let count = 0
  for (const joint of joints) count = Math.max(count, joint + 1)
  return Math.min(count, skinJoints ?? Infinity)
}

/** The size of the deformation of a mesh of `indices` over `vertices` vertices that `deformation` moves, counted before anything is
 *  built: its moves, and the bytes its words (`deformationWords`) and its nodes' sets — each naming every joint and target — take at
 *  most, which the budget a mesh has is asked of (`deformationFits`). */
export function deformationSize(
  indices: ArrayLike<number>,
  vertices: number,
  deformation: DrawnDeformation,
) {
  const { influences, targets } = shapeOf(deformation),
    triangles = indices.length / 3
  const moves = movesOf(deformation, vertices)
  const set = 1 + NODE_SET_AT.items + (influences && jointsOf(deformation)) + 2 * targets
  const words =
    deformationWords(triangles, vertices, influences, targets, moves) +
    Math.min(triangles, NODE_SETS_MOST) * set
  return { moves, bytes: 4 * words }
}

/** Whether a deformation of `bytes` bytes fits the budget a mesh's has (`RAY_TRACING_DEFORMATION_BUDGET`). */
export const deformationFits = (bytes: number) => bytes <= RAY_TRACING_DEFORMATION_BUDGET

/** The vertices of `deformation` (`vertices` of them) as `words` holds them from `at` (`deformationVertexWords` each), then their
 *  moves from `movesAt`: a weight on a joint past the skeleton the skin is drawn through left out, joint and weight zeroed, as the page
 *  codec leaves it out of the pages (`leave_unknown_joints`). */
function writeVertices(
  words: Uint32Array,
  at: number,
  movesAt: number,
  vertices: number,
  deformation: DrawnDeformation,
) {
  const floats = new Float32Array(words.buffer)
  const { joints = NO_FLOATS, weights = NO_FLOATS, targets: list } = deformation
  const { influences, targets } = shapeOf(deformation)
  const stride = deformationVertexWords(influences, targets)
  // The joints of the skeleton the skin is drawn through (`DrawnDeformation.skinJoints`), every one where none is known.
  const known = deformation.skinJoints ?? Infinity
  let move = 0
  for (let v = 0; v < vertices; v++) {
    const own = at + v * stride
    for (let k = 0; k < influences; k++) {
      const joint = joints[v * influences + k]
      if (joint >= known) continue
      words[own + k] = joint
      floats[own + influences + k] = weights[v * influences + k]
    }
    if (!targets) continue
    const head = own + DEFORMATION_VERTEX.perInfluence * influences
    words[head] = move
    for (let t = 0; t < targets; t++) {
      if (!moves(list[t], v)) continue
      const m = movesAt + DEFORMATION_MOVE_WORDS * move++
      words[m] = t
      floats.set(list[t].positions.subarray(3 * v, 3 * v + 3), m + 1)
    }
    words[head + 1] = move - words[head]
  }
}

/**
 * The deformation of the tree whose triangles are `triangles` (`RayTracingTree.triangles`) and whose wide nodes are `spans`
 * (`TreeNodeSpan`, breadth first), built over `indices` of a mesh at rest at `positions` that `deformation` moves
 * (`DrawnTriangles.deformation`, one entry a vertex) in `moves` moves (`deformationSize`): each corner of each triangle in the leaves'
 * order naming its vertex, each vertex's
 * joints, weights and moves, each node's set (the layout above), and each joint's ball at rest. None for a deformation that moves
 * nothing.
 */
export function treeDeformationOf(
  triangles: Uint32Array,
  indices: ArrayLike<number>,
  positions: ArrayLike<number>,
  deformation: DrawnDeformation,
  spans: readonly TreeNodeSpan[],
  moves: number,
): RayTracingDeformation | undefined {
  const { influences, targets } = shapeOf(deformation)
  if (!influences && !targets) return undefined
  const count = triangles.length / TRIANGLE_WORDS,
    vertices = positions.length / 3
  const verticesAt = 3 * count,
    movesAt = verticesAt + vertices * deformationVertexWords(influences, targets),
    nodesAt = movesAt + DEFORMATION_MOVE_WORDS * moves
  // Its words at their size at once, the budget asked before (`deformationSize`): nothing is built twice.
  const base = new Uint32Array(nodesAt + spans.length)
  for (let t = 0; t < count; t++) {
    const rank = triangles[TRIANGLE_WORDS * t + RAY_TRACING_TRIANGLE_AT.triangle]
    for (let c = 0; c < 3; c++) base[3 * t + c] = indices[3 * rank + c]
  }
  writeVertices(base, verticesAt, movesAt, vertices, deformation)
  const table = { words: base, verticesAt, movesAt, influences, targets }
  const nodeSets = nodeSetsOf(table, spans, base.subarray(nodesAt))
  const balls = jointBallsOf(table, vertices, positions)
  return {
    influences,
    targets,
    verticesAt,
    movesAt,
    nodesAt,
    words: base,
    sets: nodeSets[0],
    nodeSets,
    balls,
  }
}

/** The tree a distance field is built from: `tree` where it does not deform, none where it does — a deformed shape has no field, the
 *  traces of the fields meet it in the scene the rays are cast through. */
export const fieldTreeOf = <T extends { readonly deformation?: unknown }>(tree: T | undefined) =>
  tree?.deformation ? undefined : tree
