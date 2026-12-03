// A model's rows follow its world on the GPU once the session composes them: the first walk that
// moves it writes its rows whole and links them to the model's world, each at its mesh's own in
// the placement's pose; the next moves of the model send its world alone, no row written. A node
// of it that moves, or the model shown or hidden, writes the rows whole again; a model written
// outside a walk is unlinked and linked anew at the next; one its world keeps drawn out of the
// scene keeps its link; one — or a model's copies — the session refuses to link while its
// composition's kernels compile is written whole, every matrix, and linked at its next move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldModels } from '../models/models.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldPoses } from './poses.ts'
import type { PoseComposer } from './poseState.ts'
import { loadedModel, meshLinks } from '../models/models.fixture.ts'
import { placementIndex } from '../models/loadedModel.ts'
import { ModelInstances } from '../models/modelInstances.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { eachRun } from './rowRuns.fixture.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A model of two meshes in a scene, its world keeping drawn as they leave the models `keeps` names. */
function rig(keeps?: (model: object) => boolean) {
  const models = createWorldModels(createWorldRanks()),
    { loaded, drawn } = loadedModel([{ meshes: 0 }, { meshes: 1 }])
  const scene = new Object3D()
  scene.add(loaded)
  scene.updateMatrixWorld(true)
  const draws = models.drawsOf(loaded)
  const poses = createWorldPoses({ keeps }),
    sent: unknown[][] = [],
    links: { links: number; whole: boolean; world: number[]; locals: number[][] }[] = []
  const composer: PoseComposer = {
    key: scene,
    epoch: 0,
    link: (parent, world, given, whole) => {
      if (parent === loaded)
        links.push({
          links: given.length,
          whole,
          world: Array.from(world),
          locals: given.map((link) => Array.from(link.local)),
        })
    },
  }
  const frame = () =>
    poses.apply(
      scene,
      new Map(),
      models,
      eachRun((rows, from, to) => void sent.push([rows, from, to])),
      composer,
    )
  return {
    loaded,
    drawn,
    draws,
    poses,
    sent,
    links,
    frame,
    models,
    composer,
  }
}

test('the first move writes the rows and links them, the next moves send the model’s world alone', () => {
  const { loaded, draws, poses, sent, links, frame } = rig()
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  assert.equal(sent.length, 2, 'the rows written, one range each')
  assert.deepEqual(
    links.map(({ links: count, whole }) => [count, whole]),
    [[2, true]],
    'both rows linked under the model',
  )
  const written = draws.rowed.map((source) => source.rows.matrices.slice())
  loaded.position.set(4, 0, 2)
  poses.moved(loaded)
  frame()
  assert.deepEqual(
    links.slice(1).map(({ links: count, whole }) => [count, whole]),
    [[0, false]],
    'its world alone',
  )
  assert.equal(sent.length, 2, 'no range sent')
  assert.deepEqual(
    draws.rowed.map((source) => source.rows.matrices),
    written,
    'no row written',
  )
  assert.deepEqual(links.at(-1)!.world.slice(12, 15), [4, 0, 2])
})

test('a model the session refuses to link while its kernels compile has every row written, as with no session, and is linked at its next move', () => {
  const { loaded, draws, poses, links, frame, composer } = rig()
  const link = composer.link
  composer.link = () => false
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  const row = placementIndex(loaded),
    world = loaded.matrixWorld.elements
  assert.deepEqual(
    draws.rowed.map(({ rows }) => Array.from(rows.matrices.subarray(row * 16, row * 16 + 16))),
    draws.rowed.map((source) =>
      Array.from(
        multiplyMatrix4(new Float64Array(16), world, source.localOf(loaded) as Float64Array),
      ),
    ),
    'each row the model’s world times its mesh’s, written',
  )
  composer.link = link
  loaded.position.set(4, 0, 2)
  poses.moved(loaded)
  frame()
  assert.deepEqual(
    links.map(({ links: count, whole }) => [count, whole]),
    [[2, true]],
    'both rows linked at its next move',
  )
})

test('copies of a model the session refuses to link while its kernels compile are written whole, every matrix, and linked at their next move', () => {
  const grass = new ModelInstances(loadedModel(meshLinks(1)).loaded, 2)
  grass.setMatrixAt(1, new Matrix4().makeTranslation(3, 0, 0))
  const scene = new Object3D()
  scene.add(grass)
  scene.updateMatrixWorld(true)
  const models = createWorldModels(createWorldRanks())
  const [{ rows }] = models.drawsOf(grass).rowed
  let compiled = false
  const linked: boolean[] = []
  const composer: PoseComposer = {
    key: scene,
    epoch: 0,
    link(_parent, _world, links) {
      if (links.length) linked.push(compiled)
      return compiled
    },
  }
  const poses = createWorldPoses()
  const moveTo = (y: number) => {
    grass.position.y = y
    poses.moved(grass)
    poses.apply(scene, new Map(), models, () => {}, composer)
  }
  moveTo(5)
  const at = (placementIndex(grass) + 1) * 16
  assert.deepEqual([rows.matrices[at + 12], rows.matrices[at + 13]], [3, 5], 'copy 1, written')
  compiled = true
  moveTo(6)
  const before = rows.matrices.slice()
  moveTo(7)
  assert.deepEqual(
    [linked, rows.matrices],
    [[false, true], before],
    'linked at its next move, its world alone after it',
  )
})

test('a node of the graph that moves, or the model hidden, writes the rows whole and links them again', () => {
  const { loaded, drawn, draws, poses, links, frame } = rig()
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  // A node the page looked up stands for a graph node: its move is the placement's pose.
  drawn[0].name = 'first'
  const node = loaded.getObjectByName('first')!
  node.position.set(0, 3, 0)
  poses.moved(node)
  frame()
  assert.deepEqual(
    links.map(({ whole }) => whole),
    [true, true],
    'a node moved: whole',
  )
  // The session composes the rows: no matrix is written, the link carries the mesh's world in the
  // graph as this placement poses it — the node moved —, the graph left at its file's.
  assert.deepEqual(links.at(-1)!.locals[0].slice(12, 15), [0, 3, 0])
  assert.deepEqual(drawn[0].position.toArray(), [0, 0, 0], 'the graph is the file’s')
  assert.deepEqual([...draws.rowed[0].rows.matrices.slice(12, 15)], [0, 0, 0], 'none written')
  loaded.visible = false
  poses.moved(loaded)
  frame()
  assert.equal(links.length, 3)
  assert.deepEqual([draws.rowed[0].rows.live[0], draws.rowed[1].rows.live[0]], [0, 0])
})

test('a model written outside a walk is written whole at the next, its rows linked again', () => {
  const { loaded, models, poses, sent, links, frame } = rig()
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  const before = sent.length
  poses.writeModel(models, loaded, true)
  frame()
  assert.deepEqual(
    links.map(({ whole }) => whole),
    [true, true],
    'linked again, whole: the link it held stands no more',
  )
  assert.ok(sent.length > before, 'its rows were sent')
})

test('a model its world keeps drawn out of the scene keeps its link and its rows through a seating', () => {
  // Drawn as it stood while what replaced it joins, till its world lets it go (`../leaving.ts`).
  const { loaded, draws, poses, sent, links, frame, composer } = rig(() => true)
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  const before = sent.length
  loaded.removeFromParent()
  composer.epoch++
  frame()
  assert.deepEqual([links.length, sent.length], [1, before], 'neither unlinked nor written')
  assert.deepEqual([draws.rowed[0].rows.live[0], draws.rowed[1].rows.live[0]], [1, 1])
})

test('a model its world keeps drawn out of the scene keeps no link into another session', () => {
  // The link was the session's that closed: the next one holds none of it.
  const { loaded, poses, links, frame, composer } = rig(() => true)
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  loaded.removeFromParent()
  composer.key = {}
  frame()
  assert.deepEqual(
    links.map(({ links: count, whole }) => [count, whole]),
    [
      [2, true],
      [0, true],
    ],
    'unlinked',
  )
})

test('a model its world keeps drawn, linked by a session collected since, is written whole by a frame no session draws', async () => {
  // A page-led frame while the session is released: the one that linked the model closed and was
  // let go first, and no session holds its link.
  const { loaded, poses, sent, frame, composer, models } = rig(() => true)
  const closed = new WeakRef(
    (() => {
      const session = {}
      composer.key = session
      loaded.position.set(1, 0, 0)
      poses.moved(loaded)
      frame()
      composer.key = loaded
      return session
    })(),
  )
  assert.ok(await collectUntil(() => !closed.deref()), 'the closed session is let go')
  const before = sent.length
  poses.apply(
    loaded.parent!,
    new Map(),
    models,
    eachRun((rows, from, to) => void sent.push([rows, from, to])),
  )
  assert.ok(sent.length > before, 'its rows written whole: no session composes them')
})

test('a model placed under another moves alone: the one above is not written again', () => {
  const { loaded, poses, links, frame } = rig()
  loaded.position.set(1, 0, 0)
  poses.moved(loaded)
  frame()
  const inner = loadedModel([{ meshes: 0 }]).loaded
  loaded.add(inner)
  inner.position.set(0, 2, 0)
  poses.moved(inner)
  frame()
  assert.equal(links.length, 1, 'the model above keeps its link: nothing sent for it')
})
