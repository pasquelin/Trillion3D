// The guide set: what `world.guides` holds and packs, apart from any GPU — the ceiling, the
// handles' lifecycle, the packing a pass uploads, and a helper read as guides.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { helper } from '../../api/helperFamily.ts'
import { Box3 } from '../../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { GUIDE_VERTEX_CEILING, createGuideSet } from './guideSet.ts'
import { GUIDE_INSTANCE_FLOATS } from './guidePack.ts'
import { objectPieces } from './guideObject.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { pastTheLast } from '../../../../sdk-core/src/world/geometry/corners.fixture.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { families } from '../../session/host/families.ts'
// The packing a pass uploads is the guides' code, a family on demand (`packGroup`): loaded as a
// frame that shows a guide loads it.
await families.guides.load()

test('a guide above the vertex ceiling is refused by name, and nothing of it is held', () => {
  const guides = createGuideSet()
  guides.lines({ positions: new Float32Array(GUIDE_VERTEX_CEILING * 3 - 6) })
  const revision = guides.revision
  assert.throws(
    () => guides.points({ positions: [0, 0, 0, 1, 1, 1, 2, 2, 2] }),
    (error: unknown) =>
      error instanceof EngineError &&
      error.code === 'GUIDE_CEILING' &&
      error.details.ceiling === GUIDE_VERTEX_CEILING,
  )
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING - 2)
  assert.equal(guides.revision, revision, 'a refusal changes nothing')
  assert.throws(() => guides.points({ positions: [0, 0, 0, 1, 1, 1] }), EngineError)
  guides.points({ positions: [0, 0, 0] })
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING, 'exactly at the ceiling is admitted')
})

test('a dot counts two vertices against the ceiling: it is drawn as a whole instance, as a segment', () => {
  const guides = createGuideSet()
  guides.points({ positions: [0, 0, 0, 1, 1, 1, 2, 2, 2] })
  assert.equal(guides.vertexCount, 6)
  const cloud = new Geometry().setAttribute('position', new BufferAttribute(new Float32Array(6), 3))
  guides.add(new Mesh(cloud, undefined, 'points'))
  assert.equal(guides.vertexCount, 6 + 4, 'a points mesh’s dots too')
  assert.equal(guides.visibleInstances(), 5, 'one instance a dot')
  // Dots alone at the ceiling fill one vertex buffer every device makes, no more.
  assert.ok((GUIDE_VERTEX_CEILING / 2) * GUIDE_INSTANCE_FLOATS * 4 <= 268_435_456)
})

test('a handle hides, moves and leaves; every change asks for a frame', () => {
  let asked = 0
  const guides = createGuideSet(() => asked++)
  assert.equal(guides.visibleInstances(), 0, 'an empty set draws nothing')
  const line = guides.lines({ positions: [0, 0, 0, 1, 0, 0], color: 0xff0000, width: 3 })
  assert.equal(asked, 1)
  assert.equal(guides.vertexCount, 2)
  assert.equal(guides.visibleInstances(), 1)
  line.setVisible(false)
  assert.equal(line.visible, false)
  assert.equal(guides.visibleInstances(), 0, 'hidden: no instance')
  assert.equal(guides.vertexCount, 2, 'a hidden guide still counts against the ceiling')
  line.setVisible(true).setTransform([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1])
  const { data, anchor } = guides.pack()
  assert.deepEqual([...anchor], [5, 6, 7], 'anchored at the first guide')
  assert.deepEqual([...data.subarray(0, 6)], [0, 0, 0, 1, 0, 0], 'relative to the anchor')
  const words = new Uint32Array(data.buffer)
  assert.deepEqual([words[6], words[7]], [0xff0000ff, 0xff0000ff], 'each end’s r, g, b, a bytes')
  assert.equal(data[8], 3)
  const before = asked
  line.remove()
  line.remove()
  line.setVisible(false)
  assert.equal(asked, before + 1, 'a removed handle changes nothing more')
  assert.equal(guides.vertexCount, 0, 'its vertices are given back')
})

test('packing is rebuilt only when the set changed', () => {
  const guides = createGuideSet()
  guides.points({ positions: [1, 2, 3], size: 6 })
  const first = guides.pack(),
    { stamp, data } = first
  assert.equal(guides.pack().stamp, stamp, 'not packed again')
  assert.deepEqual([...first.data.subarray(0, 6)], [1, 2, 3, 1, 2, 3], 'a point: both ends alike')
  assert.equal(first.data[8], 6, 'its size is its width')
  guides.clear()
  assert.notEqual(guides.pack().stamp, stamp)
  assert.equal(guides.pack().count, 0)
  guides.points({ positions: [4, 5, 6] })
  assert.equal(guides.pack(), first, 'packed in place, nothing allocated')
  assert.equal(guides.pack().data, data, 'into the arrays it holds while they fit')
})

test('a helper is read as guides: its segments in its colour, placed where it stands', () => {
  const guides = createGuideSet()
  const box = helper.box(new Box3(new Vector3(0, 0, 0), new Vector3(1, 2, 3)), 0x00ff00)
  box.position.set(10, 0, 0)
  guides.add(box, { width: 2 })
  assert.equal(guides.vertexCount, 24, 'twelve edges')
  const { data, count, anchor } = guides.pack()
  assert.equal(count, 12)
  assert.deepEqual([...anchor], [10, 0, 0])
  const xs = Array.from({ length: count }, (_, i) => data[i * GUIDE_INSTANCE_FLOATS])
  assert.ok(
    xs.every((x) => x === 0 || x === 1),
    'the box in its own frame',
  )
  assert.equal(new Uint32Array(data.buffer)[6], 0xff00ff00)
  const grid = helper.grid(2, 2)
  assert.equal(guides.add(grid).visible, true)
  assert.equal(guides.vertexCount, 24 + 12, 'three lines each way, two ends each')
})

test('re-placing a guide at the pose it holds moves nothing, so a held frame stays', () => {
  let asked = 0
  const guides = createGuideSet(() => asked++)
  const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]
  const line = guides.lines({ positions: [0, 0, 0, 1, 0, 0] }).setTransform(pose)
  const revision = guides.revision,
    packed = guides.pack().stamp
  line.setTransform(pose).setTransform({ elements: Float32Array.from(pose) })
  assert.equal(guides.revision, revision, 'the same matrix, as numbers or as a matrix')
  assert.equal(guides.pack().stamp, packed, 'nothing packed again')
  line.setTransform([...pose.slice(0, 12), 5, 6, 8, 1])
  assert.equal(guides.revision, revision + 1, 'a moved guide still moves the revision')
  assert.equal(asked, 3)
})

// A guide drawn from a node follows it in the engine, as a page would have placed it
// every frame — moved when the node moved, and only then. `follow` is what each frame calls.
test('a guide added from a node follows it, and moves nothing while it stands still', () => {
  let asked = 0
  const guides = createGuideSet(() => asked++)
  const parent = new Group(),
    box = helper.box(new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)))
  parent.position.set(2, 0, 0)
  parent.add(box)
  guides.add(box)
  const first = guides.pack().stamp,
    revision = guides.revision
  assert.deepEqual([...guides.pack().anchor], [2, 0, 0], 'placed where the node stands when added')
  guides.follow()
  assert.equal(guides.pack().stamp, first, 'a node standing still packs nothing again')
  assert.equal(guides.revision, revision)
  parent.position.set(4, 0, 0)
  assert.equal(guides.revision, revision, 'reading the set moves nothing: the frame follows')
  guides.follow()
  assert.equal(guides.revision, revision + 1, 'its parent moved: the node moved')
  assert.deepEqual([...guides.pack().anchor], [4, 0, 0], 'the guide stands where the node does')
  assert.equal(asked, 1, 'moved in the frame that draws: no frame asked of its own')
  guides.add(box).setTransform([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 9, 9, 1])
  const placed = guides.revision
  parent.position.set(5, 0, 0)
  guides.follow()
  assert.equal(guides.revision, placed + 1, 'the first guide still follows')
  assert.deepEqual(
    [...guides.pack().data.subarray(12 * GUIDE_INSTANCE_FLOATS, 12 * GUIDE_INSTANCE_FLOATS + 3)],
    [4, 9, 9],
    'placed: it stays',
  )
})

test('a light helper drawn as a guide follows its light with no update from the page', () => {
  const guides = createGuideSet()
  const bulb = new Light('PointLight')
  guides.add(helper.pointLight(bulb, 0.5))
  bulb.position.set(1, 2, 3)
  guides.follow()
  assert.deepEqual([...guides.pack().anchor], [1, 2, 3])
  guides.add(helper.pointLight(bulb)).setVisible(false)
  const revision = guides.revision
  bulb.position.set(0, 0, 7)
  guides.follow()
  assert.equal(guides.revision, revision + 1, 'the shown guide moved, the hidden one is not read')
  assert.deepEqual([...guides.pack().anchor], [0, 0, 7])
  bulb.destroy()
  guides.follow()
  assert.equal(guides.revision, revision + 1, 'a destroyed light is let go, the frame goes on')
  assert.deepEqual([...guides.pack().anchor], [0, 0, 7], 'its guide stays where it last stood')
})

test('a line of two-wide positions is guided in the plane z = 0, as it is drawn', () => {
  const flat = new Float32Array([0, 0, 1, 2, 3, 4])
  const geometry = new Geometry().setAttribute('position', new BufferAttribute(flat, 2))
  const line = new Mesh(geometry, undefined, 'lineSegments')
  line.updateMatrixWorld()
  const [piece] = objectPieces(line, 1, 1)
  assert.deepEqual(Array.from(piece.ends), [0, 0, 0, 1, 2, 0])
})

test('a mesh read with its faces, in the foreground, packs its triangles after the scene’s guides; a hidden part is left out', () => {
  const guides = createGuideSet()
  const scene = guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const group = new Group(),
    shown = object.mesh(geometry.box(1, 1, 1)),
    hidden = object.mesh(geometry.box(1, 1, 1))
  hidden.visible = false
  group.add(shown, hidden)
  guides.add(group, { faces: true, foreground: true })
  const inScene = guides.pack(),
    inFront = guides.pack(true)
  assert.deepEqual([inScene.count, inScene.corners], [1, 0], 'the scene’s segment')
  assert.deepEqual([inFront.count, inFront.corners], [0, 36], 'twelve triangles in front')
  assert.equal(guides.vertexCount, 2 + 36)
  const front = inFront.stamp
  scene.setVisible(false)
  assert.equal(guides.pack().count, 0)
  assert.equal(guides.pack(true).stamp, front, 'the foreground, apart, not packed again')
  // Read without its faces, a triangle mesh draws nothing, as before.
  guides.clear()
  guides.add(group)
  assert.equal(guides.vertexCount, 0)
})

test('a guide of the foreground that follows its node repacks its layer alone: the scene’s grid stays packed', () => {
  const guides = createGuideSet()
  guides.lines({ positions: Array.from({ length: 600 }, (_, i) => i % 5) })
  const node = new Group()
  node.add(object.mesh(geometry.box(1, 1, 1)))
  guides.add(node, { faces: true, foreground: true })
  const grid = guides.pack().stamp,
    front = guides.pack(true).stamp
  node.position.set(3, 0, 0)
  guides.follow()
  assert.equal(guides.pack().stamp, grid, 'the scene’s layer not packed again')
  assert.notEqual(guides.pack(true).stamp, front)
  assert.deepEqual([...guides.pack(true).anchor], [3, 0, 0], 'the foreground at its own anchor')
})

/** The vertices of the guide of `g` read as `primitive`, its faces asked; every end a number. */
function guideVertices(g: Geometry, primitive: 'triangles' | 'points' | 'lineSegments') {
  const mesh = new Mesh(g, undefined, primitive)
  mesh.updateMatrixWorld()
  const [read] = objectPieces(mesh, 1, 1, true)
  assert.ok(read.ends.every(Number.isFinite), `${primitive}: no NaN end`)
  return read.vertices
}

// A host's index may name a vertex past the positions: a guide, and a pick on its faces, read the
// triangles, points and segments that exist, as the drawing does.
test('a guide leaves out a triangle, a point or a segment naming a vertex past the positions', () => {
  const g = pastTheLast()
  assert.equal(guideVertices(g, 'triangles'), 3, 'the first triangle')
  assert.equal(guideVertices(g, 'points'), 5 * 2, 'the five corners that exist')
  assert.equal(guideVertices(g, 'lineSegments'), 2 * 2, 'segments 0-1 and 2-2')
})

// The pick on a mesh's faces reads the triangles its guide draws (`meshTriangles`).
test('a guide reads the corners its draw range draws, as the drawing does', () => {
  const g = geometry.box(1, 1, 1).setDrawRange(6, 4)
  assert.equal(guideVertices(g, 'triangles'), 3, 'the third triangle alone')
  assert.equal(guideVertices(g, 'points'), 4 * 2, 'four corners')
  assert.equal(guideVertices(g, 'lineSegments'), 2 * 2, 'two segments')
})
