import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { helper } from '../../../api/helperFamily.ts'
import { accessorValues, asFloats, quad, readGlb } from './glb.fixture.ts'

test('a GLB is a header, a space-padded JSON chunk, a BIN chunk, views 4-aligned', async () => {
  const scene = new Scene()
  scene.add(object.mesh(geometry.box(2, 4, 6), material.meshStandard({ color: 0xff0000 })))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  assert.equal(json.asset.version, '2.0')
  assert.equal(json.buffers![0].byteLength, bin.byteLength)
  json.accessors!.forEach((_, rank) => accessorValues(json, bin, rank))
  const position = json.accessors![json.meshes![0].primitives[0].attributes.POSITION]
  assert.deepEqual(position.min, [-1, -2, -3])
  assert.deepEqual(position.max, [1, 2, 3])
  assert.deepEqual(json.scenes, [{ nodes: [0] }])
  assert.deepEqual(skipped, [])
})

test('vertices, lists and triangles read back as the geometry holds them', async () => {
  const scene = new Scene()
  const g = quad()
  const tinted = object.mesh(g, material.meshStandard({ vertexColors: true }))
  const plain = object.mesh(g, material.meshStandard())
  scene.add(tinted, plain)
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const [first, second] = json.meshes!.map((mesh) => mesh.primitives[0])
  const read = (rank: number) => accessorValues(json, bin, rank)
  assert.deepEqual(read(first.attributes.POSITION), asFloats(g.attributes.position.array))
  assert.deepEqual(read(first.attributes.NORMAL), asFloats(g.attributes.normal.array))
  assert.deepEqual(read(first.attributes.TEXCOORD_0), asFloats(g.attributes.uv.array))
  assert.deepEqual(read(first.attributes.COLOR_0), asFloats([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1]))
  assert.deepEqual(read(first.attributes._WEAR), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(read(first.indices!), [0, 1, 2, 0, 2, 3])
  assert.equal(json.accessors![first.indices!].componentType, 5123, '16-bit indices')
  assert.equal(first.mode, undefined, 'triangles are the default mode')
  assert.equal(second.attributes.COLOR_0, undefined, 'colours only where a material reads them')
  assert.equal(second.attributes.POSITION, first.attributes.POSITION, 'a geometry is written once')
})

test('groups are primitives wearing their material; a shared shape is one mesh', async () => {
  const scene = new Scene()
  const g = quad()
  g.addGroup(0, 3, 0)
  g.addGroup(3, 3, 1)
  const worn = [
    material.meshStandard({ color: 0xff0000 }),
    material.meshStandard({ color: 0x0000ff }),
  ]
  scene.add(object.mesh(g, worn), object.mesh(g, worn))
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  assert.equal(json.meshes!.length, 1)
  assert.deepEqual(
    json.nodes!.map((node) => node.mesh),
    [0, 0],
  )
  const [a, b] = json.meshes![0].primitives
  assert.deepEqual([a.material, b.material], [0, 1])
  assert.deepEqual(accessorValues(json, bin, a.indices!), [0, 1, 2])
  assert.deepEqual(accessorValues(json, bin, b.indices!), [0, 2, 3])
  assert.equal(json.materials!.length, 2)
})

test('lines and points keep their mode, an unindexed range is given its indices; one starting past its vertices writes nothing, told', async () => {
  const scene = new Scene()
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(12), 3))
  g.setDrawRange(1, 2)
  const past = g.clone().setDrawRange(5, 3)
  scene.add(object.lineSegments(g), object.points(quad()), object.mesh(past))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  const [lines, points] = json.meshes!.map((mesh) => mesh.primitives[0])
  assert.equal(lines.mode, 1)
  assert.equal(points.mode, 0)
  assert.deepEqual(accessorValues(json, bin, lines.indices!), [1, 2])
  assert.deepEqual(
    skipped.map(({ item, reason }) => [item === past, reason]),
    [[true, 'empty-geometry']],
  )
})

test('a mesh bent by a bone outside the export is told so before its lists and material, each wearer', async () => {
  const scene = new Scene()
  const g = quad()
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(16), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(16), 4))
  g.morphAttributes.uv = [g.attributes.uv.clone()]
  const worn = material.meshBasic({ side: 'back' })
  const meshes = [0, 1].map(() => object.mesh(g, worn))
  for (const mesh of meshes) scene.add(mesh)
  for (const mesh of meshes) mesh.skeleton = new Skeleton([object.group()])
  const { skipped } = await scene.exportGlb()
  assert.deepEqual(
    skipped.map(({ item, reason }) => [meshes.findIndex((mesh) => mesh === item), reason]),
    [
      [0, 'skin-outside'],
      [-1, 'morph-targets'],
      [-1, 'material-side'],
      [1, 'skin-outside'],
    ],
  )
})

test('a range reaching index 65 535 is written on 32 bits, those beside it below on 16, each as the list holds it', async () => {
  const scene = new Scene()
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(3 * 65536), 3))
  g.setIndex([2, 65534, 3, 0, 65535, 1, 4, 5, 6])
  for (let group = 0; group < 3; group++) g.addGroup(3 * group, 3, group)
  scene.add(object.mesh(g, [material.meshBasic(), material.meshBasic(), material.meshBasic()]))
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const ranges = json.meshes![0].primitives.map((p) => p.indices!)
  assert.deepEqual(
    ranges.map((rank) => accessorValues(json, bin, rank)),
    [
      [2, 65534, 3],
      [0, 65535, 1],
      [4, 5, 6],
    ],
  )
  assert.deepEqual(
    ranges.map((rank) => json.accessors![rank].componentType),
    [5123, 5125, 5123],
    '32-bit where 65 535, which restarts a strip, is read: its range alone',
  )
})

// Without an index, a range's corners are its vertices in order: its last decides the width.
test('an unindexed range reaching vertex 65 535 is written on 32 bits, one ending below it on 16', async () => {
  const scene = new Scene()
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(3 * 65536), 3))
  g.addGroup(0, 65535, 0)
  g.addGroup(1, 65535, 1)
  scene.add(object.mesh(g, [material.meshBasic(), material.meshBasic()]))
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  assert.deepEqual(
    json.meshes![0].primitives.map(({ indices }) => {
      const corners = accessorValues(json, bin, indices!)
      return [json.accessors![indices!].componentType, corners[0], corners.at(-1), corners.length]
    }),
    [
      [5123, 0, 65534, 65535],
      [5125, 1, 65535, 65535],
    ],
  )
})

test('the hierarchy keeps poses, names, data and hidden nodes; helpers are left out', async () => {
  const scene = new Scene()
  const group = object.group()
  group.name = 'crate'
  group.position.set(1, 2, 3)
  group.quaternion.set(0, Math.sin(0.25), 0, Math.cos(0.25))
  group.scale.set(2, 2, 2)
  group.userData = { tag: 'box' }
  const inner = object.mesh(geometry.box(1, 1, 1))
  inner.position.set(0, 1, 0)
  inner.visible = false
  const posed = object.group()
  posed.matrixAutoUpdate = false
  posed.matrix.copy(new Matrix4().makeTranslation(4, 5, 6))
  group.add(inner, posed)
  scene.add(group, helper.grid())
  const { json } = readGlb((await scene.exportGlb()).glb)
  const [top, mesh, held] = json.nodes!
  assert.equal(json.nodes!.length, 3, 'the grid is not written')
  assert.equal(top.name, 'crate')
  assert.deepEqual(top.translation, [1, 2, 3])
  assert.deepEqual(top.rotation, [0, Math.sin(0.25), 0, Math.cos(0.25)])
  assert.deepEqual(top.scale, [2, 2, 2])
  assert.deepEqual(top.extras, { tag: 'box' })
  assert.deepEqual(top.children, [1, 2])
  assert.deepEqual(mesh.translation, [0, 1, 0])
  assert.deepEqual(mesh.extensions, { KHR_node_visibility: { visible: false } })
  assert.deepEqual(held.matrix, Array.from(new Matrix4().makeTranslation(4, 5, 6).elements))
  assert.ok(json.extensionsUsed!.includes('KHR_node_visibility'))
})

test('a subtree is written where the scene shows it, under its moved parent', async () => {
  const scene = new Scene()
  const parent = object.group()
  parent.position.set(10, 0, 0)
  const child = object.mesh(geometry.box(1, 1, 1))
  child.position.set(0, 2, 0)
  parent.add(child)
  scene.add(parent)
  const { json } = readGlb((await scene.exportGlb(child)).glb)
  assert.equal(json.nodes!.length, 1)
  assert.deepEqual(
    json.nodes![0].matrix,
    Array.from(new Matrix4().makeTranslation(10, 2, 0).elements),
  )
})

test('exportGltf hands the document and the bytes of the buffer it names', async () => {
  const scene = new Scene()
  scene.add(object.mesh(geometry.box(1, 1, 1)))
  const { json, buffers } = await scene.exportGltf(scene, { bufferUri: 'crate.bin' })
  assert.equal(json.buffers![0].uri, 'crate.bin')
  assert.equal(buffers.length, 1)
  assert.equal(buffers[0].byteLength, json.buffers![0].byteLength)
  const named = await scene.exportGltf()
  assert.equal(named.json.buffers![0].uri, 'scene.bin')
  const empty = await new Scene().exportGltf()
  assert.deepEqual([empty.json.buffers, empty.buffers, empty.json.scenes], [undefined, [], [{}]])
})
