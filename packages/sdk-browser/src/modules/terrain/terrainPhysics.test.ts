// A terrain in the module: bodies rest on its height fields, fall through its holes, slide by the
// material of the layer painted under them; a ray and the character pass its holes; a write wakes
// what rests on it, and lifts what it would bury.
// Needs the module built with `terrain.cpp` (layout 25).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { jointRig, type Rig } from '../../physics/joint/kit.fixture.ts'
import { createPendingFields, createSessionHost } from '../../physics/session/kit.fixture.ts'
import { standCharacter, startModule, body } from '../../physics/kit.fixture.ts'
import {
  CommandWriter,
  PHYSICS_STEP,
  resolveShape,
} from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { HEIGHT_FIELD_HOLE } from '../../../../sdk-core/src/physics/engine.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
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

/** Each collider of `terrain` told by the session, as a world's are; returns what sends the
 *  regions written since, as a frame does: its writes reach the module. */
function sessionWrites(rig: Rig, terrain: Terrain) {
  const fields = createPendingFields()
  const host = createSessionHost(
    rig.writer,
    () => [],
    () => {},
    () => {},
    {} as never,
    fields,
  )
  for (const held of stateOf(terrain).held) if (held?.collider) held.collider.physics!._host = host
  return () => fields.write(rig.writer)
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

/** A cube resting on the ground of a joint rig, then `write` written under it by the session: its
 *  height at rest before, and where it rests after. */
async function restingCubeUnder(write: (terrain: ReturnType<typeof groundIn>) => void) {
  const rig = await jointRig()
  const terrain = groundIn(rig)
  const cube = rig.cube(24, 4, 24)
  rig.run(200)
  const before = height(rig, cube)
  const send = sessionWrites(rig, terrain)
  write(terrain)
  send()
  rig.run(120)
  return { before, after: height(rig, cube) }
}

test('heights lowered under a resting cube wake it: it falls to the new ground', async () => {
  const { before, after } = await restingCubeUnder((terrain) =>
    terrain.writeHeights({ x: 20, z: 20, width: 9, depth: 9 }, new Array(81).fill(0.5)),
  )
  assert.ok(Math.abs(before - 2) < 0.05)
  assert.ok(Math.abs(after - 1) < 0.05, `rests at ${after}`)
})

test('heights raised under a resting cube lift it: it rests on the new ground', async () => {
  // A metre and a half up: the cube, half a metre high, would lie wholly under it.
  const { after } = await restingCubeUnder((terrain) =>
    terrain.writeHeights({ x: 20, z: 20, width: 9, depth: 9 }, new Array(81).fill(3)),
  )
  assert.ok(Math.abs(after - 3.5) < 0.05, `rests at ${after}`)
})

test('a hole written under a resting cube lets it fall', async () => {
  const { after } = await restingCubeUnder((terrain) =>
    terrain.writeHoles({ x: 21, z: 21, width: 6, depth: 6 }, new Array(36).fill(1)),
  )
  assert.ok(after < 0, `fell to ${after}`)
})

test("heights written past a flat field's range land where written, by its scale", async () => {
  const rig = await jointRig()
  const terrain = groundIn(rig)
  terrain.scale.set(1, 2, 1)
  rig.run(1)
  const send = sessionWrites(rig, terrain)
  const down = async (x: number, z: number) =>
    (await rig.raycast(new Ray(new Vector3(x, 50, z), new Vector3(0, -1, 0)), { exact: true }))
      ?.point.y ?? NaN
  // Up past the flat field's one height, and a slope its first bits could not resolve.
  const slope = Array.from({ length: 81 }, (_, k) => 2 + 0.25 * (k % 9))
  terrain.writeHeights({ x: 20, z: 20, width: 9, depth: 9 }, slope)
  send()
  rig.run(1)
  for (const [i, j] of [
    [0, 0],
    [4, 6],
    [8, 8],
  ]) {
    const want = 2 * (2 + 0.25 * i)
    const at = await down(20 + i, 20 + j)
    assert.ok(Math.abs(at - want) < 0.01, `(${i}, ${j}) at ${at}, not ${want}`)
  }
  // Within what the field holds now, a write stays in place: by its scale too.
  terrain.writeHeights({ x: 22, z: 22, width: 3, depth: 3 }, new Array(9).fill(3))
  send()
  rig.run(1)
  const at = await down(23, 23)
  assert.ok(Math.abs(at - 6) < 0.01, `in place at ${at}, not 6`)
})

/** The height of the character's feet after a second standing still at `feet` on a flat field
 *  20 m a side at y 0, its quads 12..15 along x and 8..11 along z a hole (x 2 to 6, z −2 to 2). */
async function characterAfterASecond(feet: number[]) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  const quadMaterials = new Uint8Array(20 * 20)
  for (let j = 8; j < 12; j++)
    for (let i = 12; i < 16; i++) quadMaterials[j * 20 + i] = HEIGHT_FIELD_HOLE
  const field = resolveShape(new Geometry(), { x: 1, y: 1, z: 1 }, 'static', {
    type: 'heightField',
    sampleCount: 21,
    quad: 1,
    heights: new Float32Array(21 * 21),
    quadMaterials,
  })
  writer.add({
    ...body(0, 0, 0, 0),
    position: [-10, 0, -10],
    shape: field.shape,
    size: field.size,
    indices: field.indices,
  })
  const driver = standCharacter(jolt, writer.take(), feet)
  driver.press({ wishX: 0, wishZ: 0 }, 0)
  for (let t = 0; t < 1; t += PHYSICS_STEP) {
    jolt.step(driver.command(PHYSICS_STEP, jolt.active() > 0), PHYSICS_STEP)
    driver.read(jolt.character(), PHYSICS_STEP)
  }
  return jolt.character()[2]
}

test('the character stands on the field, and falls through its hole', async () => {
  const solid = await characterAfterASecond([-4, 0, 0])
  assert.ok(Math.abs(solid) < 0.05, `stands at ${solid}`)
  const holed = await characterAfterASecond([4, 0, 0])
  assert.ok(holed < -2, `fell to ${holed}`)
})
