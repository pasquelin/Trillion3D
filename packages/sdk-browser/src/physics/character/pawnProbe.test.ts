// A possessed pawn's arm sweeps through every body under its node — a group whose child has
// physics, a body with a child body —, as Unreal's spring arm ignores its owner's components
// (`FCollisionQueryParams::AddIgnoredActor`), and still stops at a wall. Run whole, page and worker,
// on the module built with ignore sets (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { liveWorld } from '../session/liveWorld.fixture.ts'

/** A static box of 1 m at `x, y, z`, with physics. */
function block(x: number, y: number, z: number) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.position.set(x, y, z)
  mesh.physics = 'static'
  return mesh
}

test('a pawn’s arm sweeps through every body under its node, and stops at the wall behind', async () => {
  const world = await liveWorld()
  const { character } = world.physics
  try {
    // At x = 0, a group with no body, its child a body around the arm's origin.
    const group = new Group()
    group.add(block(0, 1.5, 0))
    // At x = 10, a body around the origin with a child body 1.5 m behind on the arm.
    const pair = block(10, 1.5, 0)
    pair.add(block(0, 0, 1.5))
    // At x = 20, a body alone. A wall 4 m behind each, its face 3.5 m from the origin.
    const lone = block(20, 1.5, 0)
    world.scene.add(group, pair, lone, block(0, 1.5, 4), block(10, 1.5, 4), block(20, 1.5, 4))
    world.frames(3)
    const sweep = (node: Object3D, x: number) => {
      let share = Number.NaN
      const probe = character.probe(node)
      assert.ok(probe, 'the session sweeps for a pawn')
      probe([x, 1.5, 0], [x, 1.5, 10], 0.2, 'camera', (clear) => (share = clear))
      world.frame()
      return share
    }
    // The sphere stops 0.2 m short of the wall's face: at 3.3 of 10 m.
    const atWall = (share: number, label: string) =>
      assert.ok(Math.abs(share - 0.33) < 0.002, `${label}: clear share ${share}`)
    atWall(sweep(group, 0), 'a group whose child has physics')
    atWall(sweep(pair, 10), 'a body and its child body')
    atWall(sweep(lone, 20), 'a body alone')
    // A body made under a pawn in hand, 1.5 m behind, is passed through too, not stopped at.
    lone.add(block(0, 0, 1.5))
    world.frames(2)
    atWall(sweep(lone, 20), 'a child body made since')
    // Let go of, the pawns give their sets back; one taken again holds the next pawn's bodies.
    character.unprobe(pair)
    character.unprobe(lone)
    atWall(sweep(pair, 10), 'a set taken again')
    atWall(sweep(lone, 20), 'the other taken again')
  } finally {
    world.restore()
  }
})
