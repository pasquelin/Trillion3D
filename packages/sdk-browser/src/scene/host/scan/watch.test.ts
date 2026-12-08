// GEO-03: the host is allowed to write the source graph directly — `mesh.position.x = 100`,
// a lamp's intensity and pose — without calling any engine API. No revision
// announced it, and the frame was held on a stale scene. A pose write is what announces
// itself now (#6): the hooked field increments the watch's revision and the frame compares one
// integer; the other fields are a few values per node, taken by the same read.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../graph/graph.fixture.ts'
import { Group, type Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { pointLight, directionalLight } from '../graph/graphLights.fixture.ts'
import { createHostSceneWatch } from './watch.ts'
import { sameNodes } from '../world/sameNodes.fixture.ts'
import { createFrameGateCore } from '../../../frame/gate/gateCore.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'

function graphe() {
  const source = new Group()
  const mesh = G.mesh(new Geometry(), G.basicSurface())
  const light = pointLight(0xffffff, 1)
  const sun = directionalLight(0xffffff, 1)
  source.add(mesh, light, sun)
  source.updateMatrixWorld(true)
  return { source, mesh, light, sun }
}

/** The reread nodes: the source models of what is drawn, the lamps, and their ancestors. */
const drawn = (...meshes: Object3D[]) => meshes.map((node) => ({ drawSource: { node } }))

function veille(source: Object3D, ...meshes: Object3D[]) {
  const watch = createHostSceneWatch()
  watch.observe(source, drawn(...meshes))
  return watch
}

test('the first read announces a change, the next one announces nothing', () => {
  const { source } = graphe()
  const watch = veille(source)
  assert.equal(watch.take(), 'moved', 'nothing is known of this graph yet')
  assert.equal(watch.take(), 0, 'a reread with no write must be silent')
  assert.equal(watch.take(), 0, 'and stay so')
})

type Graph = ReturnType<typeof graphe>

// Each case: a write of the host, and whether the watch is told of the mesh beside the source.
for (const [name, write, withMesh] of [
  [
    'a pose written directly by the host is seen, once only',
    ({ mesh }: Graph) => void (mesh.position.x = 100),
    true,
  ],
  [
    "a directional lamp's target, outside the source graph, is seen",
    ({ sun }: Graph) => void sun.target.position.set(0, -5, 0),
    false,
  ],
] as const)
  test(name, () => {
    const graph = graphe()
    const watch = withMesh ? veille(graph.source, graph.mesh) : veille(graph.source)
    watch.take()
    write(graph)
    assert.equal(watch.take(), 'moved', 'the write must be seen')
    assert.equal(watch.take(), 0, 'and must not be announced twice')
  })

test('visibility written directly by the host is seen; a reparent reshapes', () => {
  const { source, mesh } = graphe()
  const watch = veille(source, mesh)
  watch.take()
  mesh.visible = false
  assert.equal(watch.take(), 'moved')
  assert.equal(watch.take(), 0)
  new Group().add(mesh)
  assert.equal(watch.take(), 'reshaped', 'the ancestor chain changed')
  assert.equal(watch.take(), 0)
})

test('a node reparented is written and flipped, so its roots alone follow; a node destroyed is not', () => {
  const { source, mesh } = graphe()
  const watch = veille(source, mesh)
  watch.take()
  watch.takeWritten()
  watch.takeFlipped()
  new Group().add(mesh)
  assert.equal(watch.take(), 'reshaped')
  sameNodes(watch.takeWritten(), [mesh])
  assert.deepEqual([...watch.takeFlipped()], [mesh])
  assert.equal(watch.takeDestroyed(), false, 'a reparent owes no walk of every root')
  const gone = graphe()
  const second = veille(gone.source, gone.mesh)
  second.take()
  gone.mesh.destroy()
  second.take()
  assert.equal(second.takeDestroyed(), true)
  assert.equal(second.takeDestroyed(), false, 'said once')
})

test("a lamp's intensity, colour, range and pose are seen", () => {
  const { source, light } = graphe()
  const watch = veille(source)
  for (const ecriture of [
    () => (light.intensity = 7),
    () => (light.position.x = 9),
    () => light.color.setRGB(0.25, 0.5, 0.75),
    () => (light.distance = 42),
    () => (light.innerConeAngle = 0.1),
  ]) {
    watch.take()
    ecriture()
    assert.equal(watch.take(), 'moved', `write not seen: ${ecriture}`)
    assert.equal(watch.take(), 0, 'announced twice')
  }
})

test('a write the engine made itself is settled with its revision, not announced twice', () => {
  const gate = createFrameGateCore(1)
  const { source, mesh } = graphe()
  const draws = drawn(mesh)
  gate.readScene(source, draws)
  gate.readScene(source, draws)
  const before = gate.revisions.scene
  // What `setTransform` does: writes the node, then declares the scene changed.
  mesh.position.x = 5
  gate.sceneChanged(CAUSE.posesMoved)
  gate.readScene(source, draws)
  assert.equal(gate.revisions.scene, before + 1, 'one change, one revision')
  gate.readScene(source, draws)
  assert.equal(gate.revisions.scene, before + 1, 'and none after')
  // A structural engine write: the list is read anew, the node it still watches keeping what was
  // last read of it, and the write the journal holds for it is read once at the next take — a host
  // write in the same task could not be told apart —, then none after.
  new Group().add(mesh)
  gate.sceneChanged(CAUSE.posesMoved)
  gate.readScene(source, draws)
  const reparented = gate.revisions.scene
  assert.equal(reparented, before + 3, 'the reparent costs its announce and its one read')
  gate.readScene(source, draws)
  assert.equal(gate.revisions.scene, reparented, 'and none after')
})

test("a lamp's target moved under another node: the new parent is hooked, its later pose is seen", () => {
  const gate = createFrameGateCore(1)
  const { source, sun } = graphe()
  const parent = new Group()
  source.add(parent)
  gate.readScene(source, [])
  gate.readScene(source, [])
  parent.add(sun.target)
  gate.readScene(source, []) // the reparent is a scene change: the list is rebuilt at once
  const after = gate.revisions.scene
  // Written in the tick right after the reshape frame: the new parent is already hooked.
  parent.position.y = -3
  gate.readScene(source, [])
  assert.equal(gate.revisions.scene, after + 1, 'the new parent moved: seen')
  gate.readScene(source, [])
  assert.equal(gate.revisions.scene, after + 1, 'a pose write rebuilt nothing and repeats nothing')
})

test('a bone posed by the host is seen: it moves the skin it deforms (#357)', () => {
  const { source, mesh } = graphe()
  const bone = new Group()
  source.add(bone)
  Object.assign(mesh, { skeleton: { bones: [bone] } })
  const watch = veille(source, mesh)
  watch.take()
  bone.rotation.z = 1
  assert.equal(watch.take(), 'moved', 'the bone is a drawn pose')
})

test('the nodes written are taken in the order first written, each once, and the set taken stands', () => {
  const { source, mesh, light, sun } = graphe()
  const watch = veille(source, mesh)
  watch.take()
  watch.takeWritten()
  sun.position.x = 1
  mesh.position.x = 1
  sun.position.y = 2
  light.position.x = 1
  const taken = watch.takeWritten()
  sameNodes(taken, [sun, mesh, light])
  mesh.position.y = 2
  sameNodes(taken, [sun, mesh, light], 'a later write goes to the next set')
  sameNodes(watch.takeWritten(), [mesh])
  sameNodes(watch.takeWritten(), [], 'nothing is left to take')
})
