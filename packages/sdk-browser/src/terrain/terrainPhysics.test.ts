// A terrain in the module: bodies rest on its height fields, fall through its holes, slide by the
// material of the layer painted under them; a ray passes its holes; a write wakes what rests on it.
// Needs the module built with `terrain.cpp` (layout 25).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { jointRig, type Rig } from '../physics/joints/joints.fixture.ts'
import { createSessionHost } from '../physics/session/sessionHost.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { stateOf, type Terrain } from './terrain.ts'

/** A flat terrain 32 m a side at 1.5 m, its x below 12 m painted ice (no friction), the rest of
 *  grass (friction 1), its quads 4..7 along x and 20..23 along z a hole; in `rig`'s scene. */
function groundIn(rig: Rig) {
  const { terrain, frame } = bareTerrain({
    components: [2, 2],
    grain: 16,
    heights: new Float32Array(33 * 33).fill(1.5),
    layers: [{ name: 'ice', physicalMaterial: { name: 'ice', friction: 0 } }],
    physicalMaterial: { name: 'grass', friction: 1 },
  })
  terrain.writeWeights(0, { x: 0, z: 0, width: 12, depth: 33 }, new Array(12 * 33).fill(1))
  terrain.writeHoles({ x: 4, z: 20, width: 4, depth: 4 }, new Array(16).fill(1))
  frame([16, 50, 16])
  rig.scene.add(terrain)
  return terrain
}

/** Each collider of `terrain` told by the session, as a world's are: its writes reach the module. */
function sessionWrites(rig: Rig, terrain: Terrain) {
  const host = createSessionHost(
    rig.writer,
    () => [],
    () => {},
    () => {},
    {} as never,
  )
  for (const held of stateOf(terrain).held) if (held?.collider) held.collider.physics!._host = host
}

const height = (rig: Rig, mesh: Mesh) => rig.at(mesh)[1]

test('a cube rests on the terrain at its height; over a hole, it falls through', async () => {
  const rig = await jointRig()
  groundIn(rig)
  const resting = rig.cube(24, 4, 24),
    holed = rig.cube(6, 4, 22)
  rig.run(150)
  assert.ok(Math.abs(height(rig, resting) - 2) < 0.05, `rests at ${height(rig, resting)}`)
  assert.ok(height(rig, holed) < 0, `fell to ${height(rig, holed)}`)
})

test('a ray meets the terrain at its height, and passes its holes', async () => {
  const rig = await jointRig()
  const terrain = groundIn(rig)
  rig.run(1)
  const down = (x: number, z: number) =>
    rig.raycast(new Ray(new Vector3(x, 10, z), new Vector3(0, -1, 0)), {
      exact: true,
      maxDistance: 20,
    })
  const solid = await down(24, 24)
  assert.ok(solid && Math.abs(solid.point.y - 1.5) < 1e-3, `hit at ${solid?.point.y}`)
  assert.ok(solid.object?.parent === terrain, "a terrain's collider")
  assert.equal(await down(6, 22), null)
})

test("a cube slides on the ice layer's quads, stops on the grass", async () => {
  const rig = await jointRig()
  groundIn(rig)
  const onIce = rig.cube(4, 2.1, 6),
    onGrass = rig.cube(18, 2.1, 6)
  // Of no friction themselves: two frictions meet at their mean, the ground's alone holds them.
  onIce.physics!.friction = onGrass.physics!.friction = 0
  rig.run(30)
  const before = [rig.at(onIce)[0], rig.at(onGrass)[0]]
  rig.writer.velocity(onIce.physics!._index, [3, 0, 0])
  rig.writer.velocity(onGrass.physics!._index, [3, 0, 0])
  rig.run(60)
  const iced = rig.at(onIce)[0] - before[0],
    grassed = rig.at(onGrass)[0] - before[1]
  assert.ok(iced > 2.5, `on ice it slid ${iced} m`)
  assert.ok(grassed < 1.2, `on grass it slid ${grassed} m`)
})

test('heights lowered under a resting cube wake it: it falls to the new ground', async () => {
  const rig = await jointRig()
  const terrain = groundIn(rig)
  const cube = rig.cube(24, 4, 24)
  rig.run(200)
  assert.ok(Math.abs(height(rig, cube) - 2) < 0.05)
  sessionWrites(rig, terrain)
  terrain.writeHeights({ x: 20, z: 20, width: 9, depth: 9 }, new Array(81).fill(0.5))
  rig.run(120)
  assert.ok(Math.abs(height(rig, cube) - 1) < 0.05, `rests at ${height(rig, cube)}`)
})

test('a hole written under a resting cube lets it fall', async () => {
  const rig = await jointRig()
  const terrain = groundIn(rig)
  const cube = rig.cube(24, 4, 24)
  rig.run(200)
  sessionWrites(rig, terrain)
  terrain.writeHoles({ x: 21, z: 21, width: 6, depth: 6 }, new Array(36).fill(1))
  rig.run(120)
  assert.ok(height(rig, cube) < 0, `fell to ${height(rig, cube)}`)
})
