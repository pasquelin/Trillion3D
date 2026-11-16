import { copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { boxTransform } from '../../../../math/src/geometry/box.ts'
import { families } from '../../session/host/families.ts'
import type { ModelInstances } from '../../session/world/models/modelInstances.ts'
import { copyDrawn } from '../../session/world/models/modelInstanceRows.ts'
import type { CopyData } from '../../session/world/models/copyData.ts'
import { boxTree, type BoxTree } from './surfaceTree.ts'

/**
 * THE COPIES OF A MODEL'S INSTANCES AS A QUERY OF THEIR SURFACE FINDS THEM (`world.raycastNow`,
 * `world.overlapNow`): the tree of the copies' boxes in the object's own frame — the box of the
 * model's surface placed by each copy's matrix (`boxTransform`), split at the cheapest cuts by the
 * engine's one builder (`boxTree`) —, so that a query walks the copies whose boxes it meets alone,
 * whatever their number, and visits those drawn: among the `count`, kept at their world's foliage
 * density (`copyDrawn`, the rule their rows are drawn by). Built at the first query of the copies,
 * over those below their `count`; a run written since — a matrix set, the count moved, a hand write
 * (`ModelInstances._copiesMoved`) — is a list beside the tree, its copies passed by in the tree and
 * visited from the list, until the list outgrows `4 √n` copies (64 at least): the tree is built
 * again at the next query. The object's own world is not in it: a move of the object moves nothing
 * of it. Cost: a build, `O(n log n)`, and some 70 bytes a copy — its box, its marks, its share of
 * the tree's nodes —; a query, the nodes whose boxes it meets and the list, allocating nothing a
 * node or a copy.
 */
interface CopyIndex {
  /** The box of the model's surface it was built over. */
  readonly surface: Float64Array
  readonly tree: BoxTree | null
  /** Six floats a copy below `built`: its box in the object's frame, grown out to the floats. */
  readonly boxes: Float32Array
  /** Per copy, whether a run written since the build holds it: in `moved`, out of the tree. */
  readonly stale: Uint8Array
  /** The copies written since the build, the first `listed` of it. */
  readonly moved: Int32Array
  listed: number
  /** Whether the list outgrew its room: the tree is built again at the next query. */
  outgrown: boolean
}

/** Each model's instances' index, made by their first query. */
const indices = new WeakMap<ModelInstances, CopyIndex>()

/** Scratch: a copy's matrix and its box; the walk's stack, as deep as the deepest tree built — its
 *  own, a copy's visit walking the tiles' trees on theirs (`surfaceTree.ts`). */
const copy = new Float64Array(16),
  placed = new Float64Array(6)
let stack = new Int32Array(64)

/** `x` as a float no greater than it (`down`), or no smaller: a box grown out stays a bound once
 *  its corners are floats. */
const outward = (x: number, down: boolean) =>
  Math.fround(down ? x - Math.abs(x) * 2 ** -22 - 1e-30 : x + Math.abs(x) * 2 ** -22 + 1e-30)

/** The most copies the list of those written since a build of `built` holds. */
const room = (built: number) => Math.max(64, 4 * Math.ceil(Math.sqrt(built)))

/** Copies `from` to `to`, written since `index` was built, listed apart, each once — or the list
 *  outgrown by the copies it does not hold yet: a run written again and again takes its room once.
 *  The count stops past the room left, so a long run costs the room, not its length. */
function noteMoved(index: CopyIndex, from: number, to: number) {
  const last = Math.min(to, index.stale.length - 1)
  if (index.outgrown || last < from) return
  const left = room(index.boxes.length / 6) - index.listed
  let fresh = 0
  for (let k = from; k <= last && fresh <= left; k++) if (!index.stale[k]) fresh++
  if (fresh > left) return void (index.outgrown = true)
  for (let k = from; k <= last; k++) {
    if (index.stale[k]) continue
    index.stale[k] = 1
    index.moved[index.listed++] = k
  }
}

/** The index of `model`'s copies below its `count`, each the box `surface` placed by its matrix:
 *  a copy whose place is not finite a point at the origin, which its visit passes by. */
function build(model: ModelInstances, surface: Float64Array): CopyIndex {
  const { array: matrices, count: capacity } = model.instanceMatrix,
    built = model.count
  const boxes = new Float32Array(6 * built),
    // Each box as the builder reads a triangle: its two corners, the first named twice.
    corners = new Uint32Array(3 * built)
  for (let k = 0; k < built; k++) {
    copyMatrix4(copy, matrices, 0, 16 * k)
    boxTransform(placed, 0, surface, 0, copy)
    const finite = placed.every(Number.isFinite)
    for (let a = 0; a < 6; a++) boxes[6 * k + a] = finite ? outward(placed[a], a < 3) : 0
    corners[3 * k] = corners[3 * k + 2] = 2 * k
    corners[3 * k + 1] = 2 * k + 1
  }
  const tree = boxTree(boxes, corners)
  if (tree && tree.depth > stack.length) stack = new Int32Array(tree.depth)
  const index: CopyIndex = {
    ...{ surface, tree, boxes, stale: new Uint8Array(capacity), moved: new Int32Array(capacity) },
    ...{ listed: 0, outgrown: false },
  }
  model._copiesMoved = (from, to) => noteMoved(index, from, to)
  return index
}

/** `model`'s index over the box `surface` of its model's surface, built again where it outgrew its
 *  list or was built over another. */
function indexOf(model: ModelInstances, surface: Float64Array) {
  const held = indices.get(model)
  if (held && !held.outgrown && held.surface === surface) return held
  const index = build(model, surface)
  indices.set(model, index)
  return index
}

/** The tree's copies whose boxes `meets` — every node's on the way —, each handed to `leaf` until
 *  it answers `true`; whether one did. */
function walked(tree: BoxTree, meets: Meets) {
  const { boxes, left, right, first, size, ranks } = tree
  let top = 0
  stack[top++] = 0
  while (top > 0) {
    const node = stack[--top]
    if (!meets(boxes, 6 * node)) continue
    if (left[node] >= 0) {
      stack[top++] = left[node]
      stack[top++] = right[node]
      continue
    }
    for (let slot = first[node]; slot < first[node] + size[node]; slot++)
      if (leaf(ranks[slot])) return true
  }
  return false
}

/** Whether a query's shape, in the object's frame, meets the box at word `at` of `boxes` (its low
 *  corner, then its high one). */
export type Meets = (boxes: ArrayLike<number>, at: number) => boolean

/** The walk `eachCopy` runs now: its index, the copies drawn, the rule keeping them, its test and
 *  its visit — one record, written over at each walk, read by `leaf`, none made a walk. */
const walking: {
  index: CopyIndex | undefined
  count: number
  kept: Pick<CopyData, 'kept'> | undefined
  meets: Meets
  visit: (copy: number) => boolean
} = { index: undefined, count: 0, kept: undefined, meets: () => false, visit: () => false }

/** Whether the walk's copy `at`, a leaf of its tree, is drawn, met and visited to its end. */
function leaf(at: number) {
  const index = walking.index!
  return (
    !index.stale[at] &&
    copyDrawn(at, walking.count, walking.kept) &&
    walking.meets(index.boxes, 6 * at) &&
    walking.visit(at)
  )
}

/**
 * Each copy of `model` drawn — among the `count`, kept at its world's foliage density — whose box
 * in the object's frame `meets`, `visit(copy)` called until it answers `true`: the tree's copies
 * whose boxes meet, then those written since it was built, whose boxes their visit tests itself.
 * `surface` is the box of the model's surface in its own frame (`HeldSurface.box`). One walk at a
 * time: a visit walks no copies itself.
 */
export function eachCopy(
  model: ModelInstances,
  surface: Float64Array,
  meets: Meets,
  visit: (copy: number) => boolean,
) {
  const index = indexOf(model, surface),
    count = model.count
  const kept = families.modelCopies.arrived
    ? families.modelCopies.get()!.keptCopies(model)
    : undefined
  walking.index = index
  walking.count = count
  walking.kept = kept
  walking.meets = meets
  walking.visit = visit
  try {
    let done = index.tree !== null && walked(index.tree, meets)
    for (let k = 0; !done && k < index.listed; k++) {
      const at = index.moved[k]
      done = copyDrawn(at, count, kept) && visit(at)
    }
  } finally {
    // Nothing of the copies held past their walk, a visit that threw included.
    walking.index = walking.kept = undefined
  }
}
