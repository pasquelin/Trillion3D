// The world hears the rows the physics wrote and no other: a sleeping body between two awake ones is
// not named, so it is neither followed nor uploaded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { createPlacementRows } from '../placement/rows/rows.ts'
import { createPosePlacer } from './placer.ts'
import type { Bodied } from './bodies/bodied.ts'

/** `count` meshes seated on rows of one batch under a scene, their placer, and what the world heard. */
function seated(count: number) {
  const scene = object.group(),
    shape = geometry.box(1, 1, 1),
    batch = { rows: createPlacementRows(count) },
    seats = new Map<Object3D, { batch: typeof batch; row: number }>(),
    heard: [unknown, number, number][] = []
  const placer = createPosePlacer(count, scene)
  for (let row = 0; row < count; row++) {
    const mesh = object.mesh(shape)
    scene.add(mesh)
    seats.set(mesh, { batch, row })
    placer.bind(row, row, mesh as unknown as Bodied)
  }
  const link = {
    seat: (node: Object3D) => seats.get(node) ?? null,
    seatEpoch: () => 1,
    placed: (owner: unknown, from: number, to: number) => void heard.push([owner, from, to]),
    posed() {},
  } as never
  scene._link = link
  for (const mesh of seats.keys()) mesh._link = link
  return { batch, placer, heard }
}

/** A batch of writes committing the slots `list`. */
function write({ placer }: ReturnType<typeof seated>, list: number[]) {
  placer.begin()
  placer.commit(Int32Array.from(list), list.length)
  placer.end()
}

test('awake bodies far apart are heard apart, the sleeping ones between never named', () => {
  const world = seated(64)
  write(world, [60, 3, 4, 30])
  assert.deepEqual(world.heard, [
    [world.batch, 3, 4],
    [world.batch, 30, 30],
    [world.batch, 60, 60],
  ])
})

test('a batch of writes hears only what it wrote, and none when nothing moved', () => {
  const world = seated(10)
  write(world, [1])
  world.heard.length = 0
  write(world, [7])
  assert.deepEqual(world.heard, [[world.batch, 7, 7]])
  world.heard.length = 0
  write(world, [])
  assert.deepEqual(world.heard, [])
})
