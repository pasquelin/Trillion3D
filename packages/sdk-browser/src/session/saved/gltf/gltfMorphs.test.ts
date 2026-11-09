import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { morphDelta } from '../../../../../sdk-core/src/world/geometry/drawnDeformation.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { preparedGeometries } from '../../../scene/host/prepared/geometry.ts'
import { weigh } from '../../../scene/host/prepared/nodes.ts'
import { rangesOf } from '../../../scene/host/prepared/binary.fixture.ts'
import { ARRAY_BUFFER, type GltfDocument } from './document.ts'
import { accessorValues, asFloats, readGlb } from './glb.fixture.ts'

const list = (values: number[], width: number, name = '') => {
  const attribute = new BufferAttribute(new Float32Array(values), width)
  attribute.name = name
  return attribute
}
/** A quad of two triangles, its rest positions and normals. */
function quad() {
  const g = new Geometry()
  g.setAttribute('position', list([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
  g.setAttribute('normal', list([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}
/** `values` less `rest`, element by element, as a float list holds the difference. */
const less = (values: ArrayLike<number>, rest: ArrayLike<number>) =>
  asFloats(Array.from(values, (value, i) => value - rest[i]))
/** The lowest and highest of each of three components over `values`. */
function bounds(values: number[]) {
  const min = values.slice(0, 3),
    max = values.slice(0, 3)
  for (let i = 3; i < values.length; i++) {
    min[i % 3] = Math.min(min[i % 3], values[i])
    max[i % 3] = Math.max(max[i % 3], values[i])
  }
  return { min, max }
}

/** The scene tables' layout of an exported document, field by field as the compiler copies a
 *  glTF's (`compiler/tables/documents.rs`): what the loader reads. */
const tableOf = (json: GltfDocument) =>
  ({
    buffer: 'scene.bin',
    views: json.bufferViews!.map((v) => ({
      offset: v.byteOffset,
      length: v.byteLength,
      stride: null,
    })),
    accessors: json.accessors!.map((a) => ({
      ...a,
      view: a.bufferView,
      offset: 0,
      normalized: !!a.normalized,
      min: a.min ?? null,
      max: a.max ?? null,
    })),
    meshes: json.meshes!.map((m) => ({
      name: m.name ?? '',
      weights: m.weights ?? null,
      primitives: m.primitives.map((p) => ({
        ...p,
        targets: p.targets ?? null,
        indices: p.indices ?? null,
      })),
    })),
    images: [],
  }) as unknown as TableDocument

test('absolute targets are written as displacements the loader reads back exactly', async () => {
  const g = quad()
  const open = list([0.1, -0.2, 0.3, 1, 0, 0.7, 1, 1.3, 0, 0, 1, 1 / 3], 3, 'open')
  const wide = list([-0.5, 0, 0, 1.5, 0, 0, 1.5, 1, 0, -0.5, 1, 0], 3, 'wide')
  g.morphAttributes.position = [open, wide]
  g.morphAttributes.normal = [
    list([0, 0.6, 0.8, 0, 0.6, 0.8, 0, 0, 1, 0, 0, 1], 3),
    list([0, 0, 1, 0, 0, 1, 0.6, 0, 0.8, 0.6, 0, 0.8], 3),
  ]
  const mesh = object.mesh(g, material.meshStandard())
  mesh.morphTargetInfluences![0] = 0.25
  mesh.morphTargetInfluences![1] = 0.75
  // Written first, one triangle's three 16-bit indices: six bytes, padded to eight.
  const triangle = quad()
  triangle.setDrawRange(0, 3)
  const scene = new Scene()
  scene.add(object.mesh(triangle), mesh)
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  assert.deepEqual(skipped, [])
  assert.ok(
    json.bufferViews!.every((view) => view.byteOffset % 4 === 0),
    'views 4-aligned',
  )
  assert.equal(
    json.bufferViews![json.accessors![json.meshes![0].primitives[0].indices!].bufferView]
      .byteLength,
    6,
  )
  const [primitive] = json.meshes![1].primitives
  assert.equal(primitive.targets!.length, 2)
  const rest = g.attributes.position.array,
    up = g.attributes.normal.array
  primitive.targets!.forEach((target, t) => {
    assert.deepEqual(Object.keys(target).sort(), ['NORMAL', 'POSITION'])
    const moved = accessorValues(json, bin, target.POSITION)
    assert.deepEqual(moved, less(g.morphAttributes.position[t].array, rest), `target ${t} moves`)
    const turned = accessorValues(json, bin, target.NORMAL)
    assert.deepEqual(turned, less(g.morphAttributes.normal[t].array, up), `target ${t} turns`)
    const { min, max } = json.accessors![target.POSITION]
    assert.deepEqual({ min, max }, bounds(moved), `target ${t}'s POSITION is bounded`)
    assert.equal(json.accessors![target.NORMAL].min, undefined)
    assert.equal(json.bufferViews![json.accessors![target.NORMAL].bufferView].target, ARRAY_BUFFER)
  })
  assert.deepEqual(json.meshes![1].weights, [0.25, 0.75])
  assert.deepEqual(json.meshes![1].extras, { targetNames: ['open', 'wide'] })
  assert.equal(json.nodes![1].weights, undefined, 'the node wears the mesh at its own weights')

  // The loader's reading of the same file: the displacements the engine draws, the weights worn.
  const table = tableOf(json)
  const back = await preparedGeometries(table, rangesOf(bin.buffer))(1, 0).loadVertices()
  for (const name of ['position', 'normal'])
    for (let t = 0; t < 2; t++)
      for (let v = 0; v < 4; v++)
        for (let c = 0; c < 3; c++)
          assert.equal(morphDelta(back, name, t, v, c), Math.fround(morphDelta(g, name, t, v, c)))
  const worn = new Mesh(back)
  weigh(worn as never, table.meshes[1].weights)
  assert.deepEqual(worn.morphTargetInfluences, mesh.morphTargetInfluences)
})

test('relative targets as held, a tangent xyz, colours where read, others told', async () => {
  const g = quad()
  g.setAttribute('tangent', list([1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1], 4))
  g.setAttribute('color', list([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1], 3))
  g.setAttribute('wear', list([0, 1, 2, 3, 4, 5, 6, 7], 2))
  g.setAttribute('uv', list([0, 0, 1, 0, 1, 1, 0, 1], 2))
  g.setAttribute('uv1', list([0, 0, 1, 0, 1, 1, 0, 1], 2))
  g.morphTargetsRelative = true
  const lift = [0, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 2],
    sink = lift.map((v) => -v / 3)
  g.morphAttributes.position = [list(lift, 3), list(sink, 3)]
  g.morphAttributes.normal = [0, 1, 2].map((t) => list(Array(12).fill(t / 10), 3))
  g.morphAttributes.tangent = [list([0, 0.5, 0, 9, 0, 0.5, 0, 9, 0, 0, 0, 9, 0, 0, 0, 9], 4)]
  g.morphAttributes.color = [list(Array(12).fill(-0.5), 3), list(Array(12).fill(0.25), 3)]
  g.morphAttributes.wear = [list(Array(8).fill(1), 2)]
  // A target three wide on a list two wide is not the list's: told, the other UV set written.
  g.morphAttributes.uv = [list(Array(12).fill(1), 3)]
  g.morphAttributes.uv1 = [list([0.5, 0, 0.5, 0, 0, 0.5, 0, 0.5], 2)]
  const painted = object.mesh(g, material.meshStandard({ vertexColors: true }))
  const plain = object.mesh(g, material.meshStandard())
  const scene = new Scene()
  scene.add(painted, plain)
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  assert.deepEqual(
    skipped.map(({ item, reason, field }) => [item === g, reason, field]),
    [
      [true, 'morph-targets', 'wear'],
      [true, 'morph-targets', 'uv'],
    ],
  )
  const [coloured, bare] = json.meshes!.map((m) => m.primitives[0].targets!)
  assert.deepEqual(
    coloured.map((target) => Object.keys(target).sort()),
    [
      ['COLOR_0', 'NORMAL', 'POSITION', 'TANGENT', 'TEXCOORD_1'],
      ['COLOR_0', 'NORMAL', 'POSITION'],
      ['NORMAL', 'POSITION'],
    ],
  )
  const uncoloured = coloured.map((target) =>
    Object.fromEntries(Object.entries(target).filter(([semantic]) => semantic !== 'COLOR_0')),
  )
  assert.deepEqual(bare, uncoloured, 'one write, read by both, the colours by the painted alone')
  assert.deepEqual(accessorValues(json, bin, coloured[0].POSITION), lift)
  assert.deepEqual(accessorValues(json, bin, coloured[1].POSITION), asFloats(sink))
  assert.equal(json.accessors![coloured[0].TANGENT].type, 'VEC3')
  assert.deepEqual(
    accessorValues(json, bin, coloured[0].TANGENT),
    [0, 0.5, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0],
  )
  assert.deepEqual(accessorValues(json, bin, coloured[1].COLOR_0), Array(12).fill(0.25))
  assert.deepEqual(
    accessorValues(json, bin, coloured[0].TEXCOORD_1),
    [0.5, 0, 0.5, 0, 0, 0.5, 0, 0.5],
  )
  assert.deepEqual(accessorValues(json, bin, coloured[2].NORMAL), asFloats(Array(12).fill(0.2)))
  // The third target moves normals alone: a zero POSITION, as both readers read one missing.
  const still = json.accessors![coloured[2].POSITION]
  assert.deepEqual(accessorValues(json, bin, coloured[2].POSITION), Array(12).fill(0))
  assert.deepEqual({ min: still.min, max: still.max }, bounds(Array(12).fill(0)))
  assert.deepEqual(json.meshes![0].weights, [0, 0, 0])
  assert.equal(json.meshes![0].extras, undefined, 'no target is named')
})

test('one geometry worn by many: one mesh, a node its own weights where they differ', async () => {
  const g = quad()
  g.morphAttributes.position = [list(Array(12).fill(2), 3, 'squash'), list(Array(12).fill(3), 3)]
  const paint = material.meshStandard()
  const herd = [0, 1, 2].map(() => object.mesh(g, paint))
  herd[0].morphTargetInfluences!.splice(0, 2, 0.5, 0)
  herd[1].morphTargetInfluences!.splice(0, 2, 0.5, 0)
  herd[2].morphTargetInfluences!.splice(0, 2, 0, 1)
  // Normals moved with no rest normal, a target of two points for three, empty lists: no target.
  const flat = new Geometry()
  flat.setAttribute('position', list([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  flat.morphAttributes.normal = [list(Array(9).fill(1), 3)]
  flat.morphAttributes.position = [list(Array(6).fill(1), 3)]
  const drawn = quad()
  drawn.morphAttributes.position = []
  drawn.morphAttributes.normal = []
  const scene = new Scene()
  scene.add(...herd, object.mesh(flat, paint), object.mesh(drawn, paint))
  const { glb, skipped } = await scene.exportGlb()
  const { json } = readGlb(glb)
  assert.deepEqual(skipped, [
    { item: flat, reason: 'morph-targets', field: 'normal' },
    { item: flat, reason: 'morph-targets', field: 'position' },
  ])
  assert.deepEqual(
    json.nodes!.slice(0, 3).map((n) => n.mesh),
    [0, 0, 0],
  )
  assert.deepEqual(json.meshes![0].weights, [0.5, 0])
  assert.deepEqual(json.meshes![0].extras, { targetNames: ['squash', '1'] })
  assert.deepEqual(
    json.nodes!.map((n) => n.weights),
    [undefined, undefined, [0, 1], undefined, undefined],
  )
  for (const m of json.meshes!.slice(1)) {
    assert.equal(m.weights, undefined)
    assert.equal(m.primitives[0].targets, undefined)
  }
})
