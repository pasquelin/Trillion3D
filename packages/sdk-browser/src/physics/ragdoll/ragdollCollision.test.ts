// A skinned model's collision is its ragdoll, apart from its cook (`physics.json`), as an Unreal
// skeletal mesh's is its physics asset: `model.collision` false lets go of the cook alone, the
// ragdoll still running by its mode; and the static colliders a cook made before placed by the
// model's skinned node — its skin at rest — are no collision, for its ragdoll as for any body or
// query, while a collider its model places by a node drawn as it stands stays ground.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileStreamer } from '../tiles/tiles.ts'
import { cooked, fixture, landed, settle, stubFetch } from '../tiles/tiles.fixture.ts'
import { castDown } from '../module.fixture.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** The humanoid's nodes (`ragdoll.fixture.ts`): its hips, a bone, and its body, drawn through its
 *  skin, after its fourteen bones. */
const HIPS_NODE = 0,
  SKIN_NODE = 14
/** Where the collider over the skin stands level: across the hips, through the pelvis and the
 *  tops of the thighs, as the skin at rest wraps them. */
const SKIN_HEIGHT = 1
/** The golden ramp (`ramp-tile.bin`, rising 1 m over 2 m along x) turned about z: level, or
 *  upright, its slope up. */
const LEVEL = -Math.atan(0.5),
  UPRIGHT = Math.atan(2)

/** Node `node`'s placement of the ramp at `position`, turned `angle` about z. */
const placed = (node: number, position: number[], angle: number) => ({
  ...{ node, collider: 0, position, scale: [1, 1, 1] },
  rotation: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
})

/** Streams into `world` the static colliders its humanoid's cook places by source node `node`: the
 *  golden ramp turned level across the hips, and upright along the body's middle through its
 *  pelvis, spine, chest and head — as an older cook placed the skin at rest. Returns the height a
 *  ray down beside the body meets: the level one's, or the ground's where it is none. */
async function cookedOver(world: World, node: number) {
  const bytes = new Uint8Array(await fixture('ramp-tile.bin'))
  const tile = { url: 'ramp.bin', sha256: 'a'.repeat(64), bytes: bytes.length, triangles: 2 }
  const collider = { kind: 'mesh', tiles: [{ ...tile, bounds: [0, 0, -1, 2, 1, 1] }] }
  const level = placed(node, [-Math.sqrt(5) / 2, SKIN_HEIGHT, 0], LEVEL)
  const instances = [level, placed(node, [0, 0, 0], UPRIGHT)]
  const fetched = stubFetch(cooked([collider], instances), bytes)
  const failed = (error: unknown) => {
    throw error
  }
  const tiles = createTileStreamer(world.writer, world.budget, world.bodies, () => {}, failed)
  tiles.scan(world.scene)
  await landed()
  await settle({ tiles, bodies: world.bodies, fetched }, world.view.eye, world.view.reach)
  world.run(1)
  const hit = castDown(world.jolt, 0.95)
  return new Float32Array(hit.buffer, hit.byteOffset)[3]
}

/** A humanoid of `world`, its model's cook placing colliders by `node`, made limp: the height a
 *  ray down beside it meets, and its pelvis's height 2 s later. */
async function limpOver(world: World, node: number) {
  const { ragdoll } = world.place()
  const ground = await cookedOver(world, node)
  world.run(10)
  ragdoll.fall()
  world.run(120)
  return { ground, pelvis: ragdoll.parts[0].position.y }
}

test('a model that does not collide still runs its ragdoll: limp, it falls', async () => {
  const world = await ragdollWorld()
  const { model, ragdoll } = world.place()
  model.collision = false
  world.run(10)
  const standing = ragdoll.parts[0].position.y
  assert.ok(Math.abs(standing - 1) < 1e-6, `made, it stands as animated (${standing} m)`)
  ragdoll.fall()
  world.run(120)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis < 0.3, `its pelvis lies on the ground within 2 s (${pelvis.toFixed(3)} m)`)
  assert.ok(ragdoll.fallen, 'it fell')
})

test("an older cook's skin at rest is no collision: a query and the ragdoll meet the ground", async () => {
  const { ground, pelvis } = await limpOver(await ragdollWorld(), SKIN_NODE)
  assert.ok(Math.abs(ground) < 0.01, `a ray down beside it meets the ground (${ground} m)`)
  assert.ok(pelvis < 0.3, `limp, its pelvis lies on the ground within 2 s (${pelvis.toFixed(3)} m)`)
})

test('limp, a ragdoll lies on colliders its model placed by a node drawn as it stands', async () => {
  const { ground, pelvis } = await limpOver(await ragdollWorld(), HIPS_NODE)
  assert.ok(Math.abs(ground - SKIN_HEIGHT) < 0.01, `the collider stands at ${ground} m`)
  assert.ok(pelvis > SKIN_HEIGHT - 0.2, `its pelvis lies on its model's ground (${pelvis} m)`)
})
