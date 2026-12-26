/**
 * THE POSE OF ONE PLACEMENT OF A COMPILED MODEL: each placement keeps its own
 * component-space transforms over the model's file it never writes. The graph a model's loader built is its
 * file's: its rest pose, read-only once loaded. Each placement poses the nodes it built
 * (`modelNode`), which a page, a clip, a body or a ragdoll writes; a node written away from its
 * file's pose (`posePlacement`) gives the placement matrices of its own, in the model's frame, over
 * that node's subtree of the graph — one block of the record's graph order (`orderOf`), made at
 * that first write —, each composed from its parent's: the node's own local pose where the
 * placement wrote it, the file's elsewhere. A block holds the subtrees of the nodes written
 * inside it; a node written above one takes it whole. Every object outside the blocks stands where
 * its file put it (`placedMatrix` answers none for it): a placement nobody posed holds nothing,
 * and its readers read the graph as they always did.
 *
 * Cost: a block per subtree posed, `MATRIX_VALUES` numbers and a view an object of it, made once;
 * per frame a placement wrote nodes, the objects under them composed again, one product each, at
 * the first read after the writes — none for a placement that wrote nothing.
 */
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Skeleton } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { updateTransformTree } from '../../../../../sdk-core/src/world/transform/pass.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { sameElements } from '../../../../../math/src/matrix/matrixElements.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import type { ModelRecord } from './loadedModel.ts'

/** The objects of a record's graph, parents first (depth first): each object's slot, its parent's
 *  (-1 at the top) and one past its subtree, whose slots follow it, all of them. */
type GraphOrder = {
  readonly objects: readonly Object3D[]
  readonly parent: Int32Array
  readonly end: Int32Array
  readonly slotOf: ReadonlyMap<Object3D, number>
}

/** A placement's own matrices over the subtree of a node it posed — slots `top` to `end` —, each
 *  in the model's frame (`views`, over one buffer); the node whose pose it wrote at each slot, none
 *  for one at its file's; the clock each was last composed at; and those written since. */
type Block = {
  readonly top: number
  readonly end: number
  readonly nodes: (Object3D | undefined)[]
  readonly views: readonly Float64Array[]
  readonly composed: Uint32Array
  readonly written: Uint8Array
}

/** What a placement holds of its pose: its blocks, in slot order, none overlapping, and how many
 *  times they were laid out (`layout`); the clock of its compositions; whether a node was written
 *  since the last; its readers by graph object and its skeletons by the file's. */
type Pose = {
  readonly order: GraphOrder
  blocks: Block[]
  layout: number
  clock: number
  stale: boolean
  readonly readers: Map<Object3D, PlacedObject>
  readonly skeletons: Map<Skeleton, Skeleton>
}

const orders = new WeakMap<ModelRecord, GraphOrder>()
const poses = new WeakMap<object, Pose>()

/** `record`'s graph order (`GraphOrder`), made once a record, when one of its placements is
 *  first posed. O(graph). */
function orderOf(record: ModelRecord): GraphOrder {
  const held = orders.get(record)
  if (held) return held
  const objects: Object3D[] = [],
    parents: number[] = []
  const stack: Object3D[] = [record.scene.source],
    above: number[] = [-1]
  while (stack.length) {
    const object = stack.pop()!,
      slot = objects.length
    objects.push(object)
    parents.push(above.pop()!)
    const { children } = object
    for (let k = children.length - 1; k >= 0; k--) {
      stack.push(children[k] as Object3D)
      above.push(slot)
    }
  }
  const parent = Int32Array.from(parents),
    end = new Int32Array(objects.length)
  // Each subtree's size, a child's before its parent's: its slots follow its root.
  for (let s = objects.length - 1; s >= 0; s--) {
    end[s] += 1
    if (parent[s] >= 0) end[parent[s]] += end[s]
  }
  for (let s = 0; s < objects.length; s++) end[s] += s
  const order = { objects, parent, end, slotOf: new Map(objects.map((object, s) => [object, s])) }
  orders.set(record, order)
  return order
}

/** The block of `blocks` that holds `slot`, none for a slot at its file's. O(log blocks). */
function blockAt(blocks: readonly Block[], slot: number) {
  let lo = 0,
    hi = blocks.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      block = blocks[mid]
    if (slot < block.top) hi = mid - 1
    else if (slot >= block.end) lo = mid + 1
    else return block
  }
  return undefined
}

/** A block over the subtree of `slot`, every object to compose; the blocks inside it join it. */
function openBlock(pose: Pose, slot: number) {
  const end = pose.order.end[slot],
    size = end - slot,
    space = new Float64Array(size * MATRIX_VALUES)
  const block: Block = {
    top: slot,
    end,
    nodes: new Array<Object3D | undefined>(size),
    views: Array.from({ length: size }, (_, i) =>
      space.subarray(i * MATRIX_VALUES, (i + 1) * MATRIX_VALUES),
    ),
    composed: new Uint32Array(size),
    written: new Uint8Array(size).fill(1),
  }
  const kept: Block[] = []
  for (const inner of pose.blocks) {
    if (inner.top < slot || inner.top >= end) kept.push(inner)
    else inner.nodes.forEach((node, i) => (block.nodes[inner.top - slot + i] = node))
  }
  kept.push(block)
  pose.blocks = kept.sort((a, b) => a.top - b.top)
  pose.layout++
  return block
}

/** Composes again each object of `block` written since, and each under one: its parent's matrix
 *  — the file's above the block — times its local pose, the node's where the placement wrote it,
 *  its file's elsewhere. */
function composeBlock(pose: Pose, block: Block) {
  const { objects, parent } = pose.order,
    { top, end, nodes, views, composed, written } = block
  for (let s = top; s < end; s++) {
    const i = s - top,
      p = parent[s]
    if (!written[i]) {
      if (p < top || !written[p - top]) continue
      written[i] = 1
    }
    const local = (nodes[i] ?? objects[s])._matrixElements as Float64Array
    if (p < 0) copyMatrix4(views[i], local)
    else {
      const above = p < top ? (objects[p].matrixWorld.elements as Float64Array) : views[p - top]
      multiplyMatrix4(views[i], above, local)
    }
    composed[i] = ++pose.clock
  }
  written.fill(0)
}

/** Every block of `pose` composed where its nodes were written (`stale`), the transform tree's
 *  pass first: their local matrices, and the graph's worlds, are current. */
function compose(pose: Pose) {
  pose.stale = false
  updateTransformTree(Object3D._treeOf(pose.order.objects[0]))
  for (const block of pose.blocks) composeBlock(pose, block)
}

/**
 * `node`, the scene node of `model` standing for the graph object `graph` of its `record`, was
 * written: its pose is the placement's own from now on — composed at the next read — when it is
 * already, or `moved` says it stands away from its file's, asked then alone; a node still at its
 * file's pose leaves the placement as it was. O(log blocks); the first write of a placement makes
 * its record's graph order once a record (O(graph)), the first under no block its block
 * (O(subtree)).
 */
export function posePlacement(
  model: object,
  record: ModelRecord,
  node: Object3D,
  graph: Object3D,
  moved: (node: Object3D, graph: Object3D) => boolean,
) {
  let pose = poses.get(model)
  if (!pose) {
    if (!moved(node, graph)) return
    const order = orderOf(record),
      held = { readers: new Map(), skeletons: new Map() }
    poses.set(model, (pose = { order, blocks: [], layout: 0, clock: 0, stale: false, ...held }))
  }
  const slot = pose.order.slotOf.get(graph)
  if (slot === undefined) return
  const held = blockAt(pose.blocks, slot)
  if (!held?.nodes[slot - held.top] && !moved(node, graph)) return
  const block = held ?? openBlock(pose, slot)
  block.nodes[slot - block.top] = node
  block.written[slot - block.top] = 1
  pose.stale = true
}

/** Whether a pose of `model`'s placement was written since the last read of it. */
export const poseWaits = (model: object) => poses.get(model)?.stale ?? false

/** Scratch of `poseStands`. */
const placed = new Float64Array(MATRIX_VALUES)

/** Whether `node`, the scene node of `model` for `graph`, stands at the pose last composed for it:
 *  its file's while the placement wrote none (`moved`, as `posePlacement`), else the product its
 *  block holds. False while a write of it waits. */
export function poseStands(
  model: object,
  node: Object3D,
  graph: Object3D,
  moved: (node: Object3D, graph: Object3D) => boolean,
) {
  const pose = poses.get(model),
    slot = pose?.order.slotOf.get(graph) ?? -1,
    block = pose && blockAt(pose.blocks, slot)
  if (!pose || !block?.nodes[slot - block.top]) return !moved(node, graph)
  const { top, views, written } = block
  if (written[slot - top]) return false
  // Read, the world brings the local matrix up to date.
  void node.worldMatrix
  const above = pose.order.parent[slot],
    local = node._matrixElements as Float64Array
  if (above < 0) return sameElements(views[slot - top], local)
  const parent = above < top ? pose.order.objects[above].matrixWorld.elements : views[above - top]
  return sameElements(views[slot - top], multiplyMatrix4(placed, parent as Float64Array, local))
}

/** One object of a placement's graph as the placement poses it (`placedObject`): the block that
 *  holds it found again only when the blocks were laid out anew, every read composing first. */
class PlacedObject {
  readonly #pose: Pose
  readonly #slot: number
  #layout = -1
  /** Its matrix and the clocks of its block, found at the layout `#layout`; none at its file's. */
  #view: Float64Array | undefined
  #clocks: Uint32Array | undefined
  #at = 0
  constructor(pose: Pose, graph: Object3D) {
    this.#pose = pose
    this.#slot = pose.order.slotOf.get(graph) ?? -1
  }
  /** The placement's pose composed where written, its block found again where laid out anew. */
  #read() {
    const pose = this.#pose
    if (pose.stale) compose(pose)
    if (this.#layout === pose.layout) return
    this.#layout = pose.layout
    const block = this.#slot < 0 ? undefined : blockAt(pose.blocks, this.#slot)
    this.#at = block ? this.#slot - block.top : 0
    this.#view = block?.views[this.#at]
    this.#clocks = block?.composed
  }
  /** Its matrix in the model's frame; `undefined` at its file's. */
  matrix() {
    this.#read()
    return this.#view
  }
  /** The clock it was composed at, 0 at its file's. */
  clock() {
    this.#read()
    return this.#clocks ? this.#clocks[this.#at] : 0
  }
}

/** `graph`, an object of `model`'s graph, as the placement poses it (`PlacedObject`): made once a
 *  placement and object; none while the placement holds no pose. */
export function placedObject(model: object, graph: Object3D) {
  const pose = poses.get(model)
  if (!pose) return undefined
  let reader = pose.readers.get(graph)
  if (!reader) pose.readers.set(graph, (reader = new PlacedObject(pose, graph)))
  return reader
}

/**
 * The matrix of `graph`, an object of `model`'s graph, in the model's frame as this placement
 * poses it, composed first where a node was written; `undefined` where it stands where its file
 * put it — read the graph's own (`matrixWorld`). A view the placement keeps: read it, never keep
 * it past the next write. Two lookups; O(log blocks) once the blocks were laid out anew.
 */
export const placedMatrix = (model: object, graph: Object3D): Float64Array | undefined =>
  placedObject(model, graph)?.matrix()

/** A bone of a placement's skeleton (`placedSkeleton`): its file's name, its world in the model's
 *  frame as the placement poses it — the file's bone's where it does not —, and the clock it was
 *  composed at, what a palette holds a bone by (`_worldVersion`, `deformation/skinPalettes.ts`). */
class PlacedBone extends PlacedObject {
  readonly #bone: Object3D
  constructor(pose: Pose, bone: Object3D) {
    super(pose, bone)
    this.#bone = bone
  }
  /** Read as a node's world (`matrixWorld.elements`): the bone itself answers it. */
  get matrixWorld() {
    return this
  }
  get elements() {
    return this.matrix() ?? this.#bone.matrixWorld.elements
  }
  get name() {
    return this.#bone.name
  }
  get _worldVersion() {
    return this.clock()
  }
}

/**
 * `skeleton`, a skin of `model`'s file, as this placement poses it: the file's own while the
 * placement holds no pose — no node written away from its file's —; else the same bind over bones
 * of the placement's (`PlacedBone`) — its inverse bind matrices the file's, shared, never copied
 * —, made once a placement and skin. What its rows' joint matrices are written from
 * (`placedRows.ts`).
 */
export function placedSkeleton(model: object, skeleton: Skeleton): Skeleton {
  const pose = poses.get(model)
  if (!pose) return skeleton
  let own = pose.skeletons.get(skeleton)
  if (!own) {
    const bones = skeleton.bones.map((bone) => new PlacedBone(pose, bone)) as unknown as Object3D[]
    const { boneInverses, inverses } = skeleton
    own = Object.assign(Object.create(Skeleton.prototype) as Skeleton, {
      isSkeleton: true,
      bones,
      boneInverses,
      inverses,
    })
    pose.skeletons.set(skeleton, own)
  }
  return own
}
