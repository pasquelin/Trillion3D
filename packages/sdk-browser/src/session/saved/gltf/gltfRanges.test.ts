// The ranges an export writes: the corners each draws as the engine draws them (`drawnGroups`),
// nothing for a range or a mesh that draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { drawnGroups } from '../../../../../sdk-core/src/world/geometry/corners.ts'
import { accessorValues, quad, readGlb } from './glb.fixture.ts'

test('a corner naming a vertex past the positions is written as drawn, its geometry noted once: its triangle, point or segment left out, a strip and a loop as segments', async () => {
  const scene = new Scene()
  const g = quad()
  g.setIndex([0, 1, 2, 2, 1, 4])
  const none = quad()
  none.setIndex([0, 1, 4])
  scene.add(object.mesh(g), object.points(g), object.lineSegments(g))
  scene.add(object.line(g), object.lineLoop(g), object.mesh(none))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  const strip = [0, 1, 1, 2, 2, 2, 2, 1]
  assert.deepEqual(
    {
      meshes: json.meshes!.map(({ primitives: [p] }) => [
        p.mode,
        accessorValues(json, bin, p.indices!),
      ]),
      skipped: skipped.map(({ item, reason }) => [item === none, reason]),
    },
    {
      meshes: [
        [undefined, [0, 1, 2]],
        [0, [0, 1, 2, 2, 1]],
        [1, [0, 1, 2, 2]],
        [1, strip],
        [1, strip],
      ],
      skipped: [
        [false, 'missing-vertices'],
        [true, 'missing-vertices'],
        [true, 'empty-geometry'],
      ],
    },
  )
})

// A range covers the corners the engine draws (`cornerSpan`): from its start rounded down, its
// count from there, whole triangles alone — a trailing partial one is not glTF's.
test('a range is written as the engine draws it: from a start at a fraction, whole triangles alone, indexed or not', async () => {
  const scene = new Scene()
  const ranges = [
    [null, 1.5, 3],
    [[0, 1, 2, 3], 1.5, 3],
    [[0, 0, 1, 2, 0, 2, 3], 1.5, Infinity],
    [[0, 1, 2, 0, 2, 3, 0], 0, Infinity],
    [null, 0, Infinity],
  ] as const
  const shapes = ranges.map(([index, start, count]) => {
    const g = new Geometry().setAttribute('position', quad().attributes.position)
    if (index) g.setIndex([...index])
    return g.setDrawRange(start, count)
  })
  for (const g of shapes) scene.add(object.mesh(g))
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  assert.deepEqual(
    json.meshes!.map(({ primitives: [p] }) => accessorValues(json, bin, p.indices!)),
    shapes.map((g) => Array.from(drawnGroups(g, 'triangles'))),
  )
})

test('a range that draws nothing writes no material', async () => {
  const scene = new Scene()
  const g = quad()
  g.setIndex([0, 1, 2, 0, 2, 9]) // 9: past the four positions
  g.addGroup(0, 3, 0)
  g.addGroup(3, 3, 1)
  scene.add(object.mesh(g, [material.meshBasic(), material.meshBasic()]))
  const { json } = readGlb((await scene.exportGlb()).glb)
  assert.deepEqual([json.meshes![0].primitives.length, json.materials!.length], [1, 1])
})

test('a mesh drawing nothing — no range drawing, with one material or several, or no position, bent by its bones or not — writes its node alone, told: no mesh, accessor or material', async () => {
  const scene = new Scene()
  const [one, several, two, bent] = [0, 0, 2, 0].map((count) => quad().setDrawRange(0, count))
  const none = new Geometry()
  none.setAttribute('position', new BufferAttribute(new Float32Array(0), 3))
  const shapes = [one, several, two, bent, none] // two: two corners, no triangle
  const meshes = shapes.map((g) =>
    object.mesh(g, g === several ? [material.meshBasic()] : undefined),
  )
  const bone = object.group()
  for (const rank of [3, 4]) {
    const count = shapes[rank].attributes.position.count * 4
    shapes[rank].setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count), 4))
    shapes[rank].setAttribute('skinWeight', new BufferAttribute(new Float32Array(count), 4))
    // The last one's bone is outside what is exported.
    meshes[rank].skeleton = new Skeleton([rank === 3 ? bone : object.group()])
  }
  scene.add(bone)
  for (const mesh of meshes) scene.add(mesh)
  const { glb, skipped } = await scene.exportGlb()
  const { json } = readGlb(glb)
  assert.deepEqual(
    {
      nodes: json.nodes!.map((node) => node.mesh),
      accessors: json.accessors?.map(({ type, count }) => `${type} ${count}`),
      materials: json.materials?.length,
      skipped: skipped.map(({ item, reason }) => [shapes.indexOf(item as Geometry), reason]),
    },
    {
      nodes: [undefined, undefined, undefined, undefined, undefined, undefined],
      accessors: undefined,
      materials: undefined,
      skipped: shapes.map((_, rank) => [rank, 'empty-geometry']),
    },
  )
})
