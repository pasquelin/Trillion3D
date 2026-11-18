// A frame walks its moved nodes in the order first moved, each once: the rows, the links and the
// models it writes follow that order, whatever a slot reused or a pose that throws left behind.
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Seat } from '../batches.ts'
import type { LoadedModel } from '../models/loadedModel.ts'
import { createWorldPoses } from './poses.ts'
import { loadedModel, noModels } from '../models/models.fixture.ts'
import { sameNodes } from '../../../scene/host/world/sameNodes.fixture.ts'

/** Seats whose reads are told: the walk's order. */
function toldSeats() {
  const read: unknown[] = []
  return { read, seats: { get: (node: Mesh) => (read.push(node), undefined) } as never }
}

test('each moved node is walked once, in the order first moved', () => {
  const scene = new Group()
  const [a, b, c] = [new Group(), new Group(), new Group()]
  scene.add(a, b, c)
  const poses = createWorldPoses(),
    { read, seats } = toldSeats()
  for (const node of [c, a, c, b, a]) poses.moved(node)
  assert.equal(poses.pending, true)
  poses.apply(scene, seats, noModels(), nothing)
  sameNodes(read, [c, a, b])
  assert.equal(poses.pending, false)
  read.length = 0
  poses.apply(scene, seats, noModels(), nothing)
  sameNodes(read, [], 'nothing moved: nothing walked')
})

test('a node under another moved node is walked with it, in the order of the topmost', () => {
  const scene = new Group()
  const [top, leaf, lone] = [new Group(), new Group(), new Group()]
  scene.add(top, lone)
  top.add(leaf)
  const poses = createWorldPoses(),
    { read, seats } = toldSeats()
  for (const node of [leaf, lone, top]) poses.moved(node)
  poses.apply(scene, seats, noModels(), nothing)
  sameNodes(read, [lone, top, leaf])
})

test('a node destroyed in the batch and the node that took its slot are told apart', () => {
  const scene = new Group()
  const gone = new Group()
  scene.add(gone)
  const poses = createWorldPoses(),
    { read, seats } = toldSeats()
  poses.moved(gone)
  gone.destroy()
  const taker = new Group(),
    child = new Group()
  assert.equal(taker.index, gone.index)
  scene.add(taker)
  taker.add(child)
  for (const node of [child, taker, gone, taker]) poses.moved(node)
  poses.apply(scene, seats, noModels(), nothing)
  sameNodes(read, [taker, child], 'the child through its parent, the dead node nowhere')
})

/** A model holding `count` nodes, under `scene`. */
function modelWithNodes(scene: Group, count: number) {
  const { loaded } = loadedModel([{ meshes: 0 }])
  scene.add(loaded)
  return {
    loaded,
    nodes: Array.from({ length: count }, () => loaded.add(new Group()) && loaded.children.at(-1)!),
  }
}

test('a model is posed once, in the order its nodes first moved, and after a throw anew', () => {
  const scene = new Group()
  const first = modelWithNodes(scene, 2),
    second = modelWithNodes(scene, 1)
  const posed: LoadedModel[] = []
  let refuse = false
  const models = {
    pose(model: LoadedModel) {
      posed.push(model)
      if (refuse) throw new Error('pose')
      return undefined
    },
  } as never
  const poses = createWorldPoses(),
    seats = new Map<Mesh, Seat>()
  for (const node of [second.nodes[0], first.nodes[0], first.nodes[1]]) poses.moved(node)
  poses.apply(scene, seats, models, nothing)
  sameNodes(posed, [second.loaded, first.loaded])
  posed.length = 0
  poses.apply(scene, seats, models, nothing)
  sameNodes(posed, [], 'none kept for the next frame')
  // A throw leaves what moved to the next frame, and of the models only what it finds again.
  refuse = true
  poses.moved(first.nodes[0])
  assert.throws(() => poses.apply(scene, seats, models, nothing), /pose/)
  refuse = false
  posed.length = 0
  first.nodes[0].destroy()
  poses.moved(second.nodes[0])
  poses.apply(scene, seats, models, nothing)
  sameNodes(posed, [second.loaded], 'the model of the node gone is not posed from memory')
})
