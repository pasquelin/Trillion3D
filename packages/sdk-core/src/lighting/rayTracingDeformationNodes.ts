import { length3 } from '../../../math/src/vector/vector.ts'

/**
 * HOW FAR EACH NODE OF A DEFORMED TREE CAN MOVE (#1867): a ray's walk grows each box of the tree by how far the pose can move the
 * triangles under it, not by how far it moves the whole mesh — on a character whose hand moves a metre, the boxes of its foot stay
 * tight. A node's reach is measured on its set, once a pose, on the CPU (`sceneTraceReaches.ts`), the walk reading one float:
 * the joints that weigh a vertex under it, whether the blend leaves a vertex under it in place (its weights total no more than zero:
 * its moves are carried unstretched), and, for each target that moves one, the largest move it makes there; the pose gives each joint
 * how far it carries the vertices it weighs (`jointBallsOf`: the ball of those vertices at rest, which the pose's joint carries) and
 * each target its weight.
 *
 * The cost law: a pose measures the sets, never the nodes. Nodes of the same joints and moves share one set, the moves rounded up to
 * powers of two so that they do; a mesh has `NODE_SETS_MOST` sets at most, a node past them taking its parent's, which holds its own.
 */

/** The words of a node's set before its joints, by name: its joint count, its target count, and whether the blend leaves a vertex under
 *  it in place (`loose`, 1 or 0: its weights total no more than zero). */
export const NODE_SET_AT = { joints: 0, targets: 1, loose: 2, items: 3 } as const

/** The most sets a mesh's nodes share: what a pose measures and writes at most, whatever the triangles. */
export const NODE_SETS_MOST = 256

/** The words of a move: its target, then its displacement. */
export const DEFORMATION_MOVE_WORDS = 4

/** The words of a vertex's parts: a joint and its weight (`perInfluence`, an influence), then its first move and their count (`moves`,
 *  where the mesh has targets). One rule, the scene trace's WGSL printed from it (`sceneTraceDeformWgsl.ts`). */
export const DEFORMATION_VERTEX = { perInfluence: 2, moves: 2 } as const

/** The words of a vertex of a deformation of `influences` joints a vertex and `targets` targets: its joints and weights, then its
 *  first move and their count where there are targets (`DEFORMATION_VERTEX`). */
export const deformationVertexWords = (influences: number, targets: number) =>
  DEFORMATION_VERTEX.perInfluence * influences + (targets ? DEFORMATION_VERTEX.moves : 0)

/** A wide node of a tree, as its sets are made from: the range of its children with children of their own (their first and how many,
 *  consecutive nodes) and the ranges of the triangles of its leaf children (the first in the leaves' order and how many). */
export interface TreeNodeSpan {
  readonly children: readonly [number, number]
  readonly leaves: readonly (readonly [number, number])[]
}

/** What a deformation's vertices are read by: its words (`RayTracingDeformation.words`), where its vertices and moves begin, its
 *  influences and targets. */
interface VertexTable {
  readonly words: Uint32Array
  readonly verticesAt: number
  readonly movesAt: number
  readonly influences: number
  readonly targets: number
}

/** The joints, whether the blend leaves a vertex in place, and the largest moves of a node: what `nodeSetsOf` lays. */
type NodeSet = { joints: Set<number>; loose: boolean; moves: Map<number, number> }

/** The joints that weigh vertex `vertex`, whether the blend leaves it in place, and the length of each move it makes, by target,
 *  added into `set`. */
function addVertex(table: VertexTable, floats: Float32Array, vertex: number, set: NodeSet) {
  const { words, verticesAt, movesAt, influences, targets } = table
  const at = verticesAt + vertex * deformationVertexWords(influences, targets)
  let total = 0
  for (let k = 0; k < influences; k++) {
    const weight = floats[at + influences + k]
    total += weight
    if (weight !== 0) set.joints.add(words[at + k])
  }
  // A vertex whose weights total no more than zero keeps its place under the blend (`skinBlendFn`, its one rule): its moves are not
  // stretched.
  if (influences && !(total > 0)) set.loose = true
  if (!targets) return
  const head = at + DEFORMATION_VERTEX.perInfluence * influences
  const first = words[head],
    count = words[head + 1]
  for (let m = first; m < first + count; m++) {
    const move = movesAt + DEFORMATION_MOVE_WORDS * m
    const length = length3(floats[move + 1], floats[move + 2], floats[move + 3])
    set.moves.set(words[move], Math.max(set.moves.get(words[move]) ?? 0, length))
  }
}

/** The set of each node of `spans` (`TreeNodeSpan`, breadth first): the vertices of its leaves' triangles (`table`'s corners), and its
 *  children's sets. */
function setsOf(table: VertexTable, spans: readonly TreeNodeSpan[]) {
  const floats = new Float32Array(table.words.buffer, table.words.byteOffset, table.words.length)
  const sets: NodeSet[] = new Array(spans.length)
  for (let n = spans.length - 1; n >= 0; n--) {
    const set: NodeSet = { joints: new Set(), loose: false, moves: new Map() }
    for (const [first, count] of spans[n].leaves)
      for (let corner = 3 * first; corner < 3 * (first + count); corner++)
        addVertex(table, floats, table.words[corner], set)
    const [child, children] = spans[n].children
    for (let c = child; c < child + children; c++) {
      set.loose ||= sets[c].loose
      for (const joint of sets[c].joints) set.joints.add(joint)
      for (const [target, length] of sets[c].moves)
        set.moves.set(target, Math.max(set.moves.get(target) ?? 0, length))
    }
    sets[n] = set
  }
  return sets
}

/** The exponent of the power of two a displacement of `length` metres is rounded up to, below a metre too: -∞ for none, whose power is 0. */
const moveExponent = (length: number) => Math.ceil(Math.log2(length))

/** The items of `set` as its words hold them: its joints, increasing, then each target and its largest move, rounded up to a power of
 *  two. */
const itemsOfSet = ({ joints, moves }: NodeSet) => [
  ...[...joints].sort((a, b) => a - b),
  ...[...moves]
    .sort(([a], [b]) => a - b)
    .flatMap(([target, length]) => [target, 2 ** moveExponent(length)]),
]

/** The sets `sets` as words: a word a set — where it begins among them —, then each: its head (`NODE_SET_AT`), its joints, then for each
 *  target the target and its largest move (an `f32`, metres). */
function setWords(sets: readonly { readonly set: NodeSet; readonly items: readonly number[] }[]) {
  const words = new Uint32Array(
    sets.reduce((sum, { items }) => sum + 1 + NODE_SET_AT.items + items.length, 0),
  )
  const floats = new Float32Array(words.buffer)
  let next = sets.length
  sets.forEach(({ set: { joints, loose, moves }, items }, rank) => {
    words[rank] = next
    words[next + NODE_SET_AT.joints] = joints.size
    words[next + NODE_SET_AT.targets] = moves.size
    words[next + NODE_SET_AT.loose] = Number(loose)
    next += NODE_SET_AT.items
    items.forEach((item, k) => {
      const move = k >= joints.size && (k - joints.size) % 2 === 1
      ;(move ? floats : words)[next + k] = item
    })
    next += items.length
  })
  return words
}

/**
 * The sets the nodes of `spans` share (the header's cost law), as words (`setWords`), and the rank among them of each node's, written
 * into `ofNode`: the first `NODE_SETS_MOST` met from the root down, a node whose own is none of them taking its parent's.
 */
export function nodeSetsOf(
  table: VertexTable,
  spans: readonly TreeNodeSpan[],
  ofNode: Uint32Array,
) {
  const sets = setsOf(table, spans)
  const ranks = new Map<string, number>(),
    kept: { set: NodeSet; items: number[] }[] = []
  // A node comes after its parent, whose rank it finds at its own place.
  spans.forEach(({ children: [child, children] }, n) => {
    const set = sets[n],
      items = itemsOfSet(set),
      name = `${set.loose} ${set.joints.size} ${items.join(' ')}`
    let rank = ranks.get(name)
    if (rank === undefined && kept.length < NODE_SETS_MOST) {
      ranks.set(name, (rank = kept.length))
      kept.push({ set, items })
    }
    ofNode[n] = rank ??= ofNode[n]
    ofNode.fill(rank, child, child + children)
  })
  return setWords(kept)
}

/**
 * The ball at rest of the vertices each joint weighs (`[x, y, z, radius]` a joint, a radius of -1 for a joint that weighs none): what
 * a pose's joint carries, so how far it moves them (`sceneTracePoses.ts`, `jointReaches`). `positions` are the rest vertices.
 */
export function jointBallsOf(table: VertexTable, vertices: number, positions: ArrayLike<number>) {
  const { words, verticesAt, influences, targets } = table
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const stride = deformationVertexWords(influences, targets)
  // Each weighed joint of each vertex.
  const each = (visit: (joint: number, v: number) => void) => {
    for (let v = 0; v < vertices; v++) {
      const at = verticesAt + v * stride
      for (let k = 0; k < influences; k++)
        if (floats[at + influences + k] !== 0) visit(words[at + k], v)
    }
  }
  let joints = 0
  each((j) => void (joints = Math.max(joints, j + 1)))
  const box = new Float64Array(6 * joints).fill(Infinity)
  for (let j = 0; j < joints; j++) box.fill(-Infinity, 6 * j + 3, 6 * j + 6)
  each((j, v) => {
    for (let a = 0; a < 3; a++) {
      box[6 * j + a] = Math.min(box[6 * j + a], positions[3 * v + a])
      box[6 * j + 3 + a] = Math.max(box[6 * j + 3 + a], positions[3 * v + a])
    }
  })
  const balls = new Float32Array(4 * joints)
  for (let j = 0; j < joints; j++) {
    const empty = box[6 * j] > box[6 * j + 3]
    for (let a = 0; a < 3; a++)
      balls[4 * j + a] = empty ? 0 : (box[6 * j + a] + box[6 * j + 3 + a]) / 2
    balls[4 * j + 3] = -1
  }
  each((j, v) => {
    const d = length3(
      positions[3 * v] - balls[4 * j],
      positions[3 * v + 1] - balls[4 * j + 1],
      positions[3 * v + 2] - balls[4 * j + 2],
    )
    // Rounded up to a float: the ball holds every vertex.
    balls[4 * j + 3] = Math.max(balls[4 * j + 3], d * (1 + 2 ** -20))
  })
  return balls
}
