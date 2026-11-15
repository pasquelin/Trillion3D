// A skinned model's collision is its ragdoll, apart from its cook (`physics.json`), as an Unreal
// skeletal mesh's is its physics asset: `model.collision` false lets go of the cook alone, the
// ragdoll still running by its mode; and the static colliders a cook made before placed by the
// model's skinned node — its skin at rest — are no collision, for its ragdoll as for any body or
// query, while a collider its model places by a node drawn as it stands stays ground. Its parts
// meet each other as its make lets them, or none of them (`selfCollision` false), written to the
// module only when that changes what it holds, and read (`partsApart`). A part on overlap passes
// into a static body, which hears it enter and no contact; a moving body's blow its reflexes answer
// is told to a page that listens (`on('struck')`), and written for no other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT, OP } from '../../../../sdk-core/src/physics/layout.ts'
import { sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createTileStreamer } from '../tiles/tiles.ts'
import { cooked, fixture, landed, settle, stubFetch } from '../tiles/tiles.fixture.ts'
import { castDown, events } from '../module.fixture.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { contactsOf, tellContacts } from './ragdollContacts.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** The humanoid's nodes (`ragdollHumanoid.fixture.ts`): its hips, a bone, and its body, drawn
 *  through its skin, after its sixteen bones. */
const HIPS_NODE = 0,
  SKIN_NODE = 16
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

test("its parts kept apart or not is written once a change, and nothing while the words are those the module holds — a change set back to its make's included (no module)", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  madeIn(page)
  const written = () => {
    page.frame()
    return ofOp(taken(page.writer), OP.ragdollCollision)
  }
  assert.equal(written().length, 0, 'as made: nothing')
  ragdoll.selfCollision = false
  const [apart, ...more] = written()
  assert.ok(apart && !more.length, 'one change, one command')
  assert.deepEqual([apart.words[2], apart.words[3]], [ragdoll.parts.length, 0], 'none meet')
  assert.equal(written().length, 0, 'held: nothing again')
  ragdoll.selfCollision = true
  const [met, ...again] = written()
  assert.ok(met && !again.length, 'set back: one command')
  assert.deepEqual([...met.words.subarray(3, 6)], [1, 0xffffffff, 0xffffffff], "the make's words")
  assert.equal(written().length, 0, 'held: nothing again')
  ragdoll.selfCollision = false
  ragdoll.selfCollision = true
  assert.equal(written().length, 0, "changed and set back in a frame: the module's words, none")
})

/** How far its left thigh is turned in across its right leg, radians: its left calf's centre 0.12 m
 *  past its right one's, its thigh through the right thigh — within its hip's 45° cone. */
const CROSSED = 0.5

/** How far its left calf's centre stands past its right one's toward its right (`+x`), m: a
 *  humanoid of `self` (`selfCollision`) held active with no reflex and no gravity, its legs apart
 *  as it began, while its animation turns its left leg in across its right one (`CROSSED`). */
async function crossing(self: boolean) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll, model } = world.place()
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.selfCollision = self
  const thigh = model.bone(ragdoll.part('thigh', -1).bone)!
  world.run(2)
  ragdoll.mode = 'active'
  world.run(10)
  // Turned about `z`, its front's axis: its foot swings toward its right, as a clip writes it.
  world.run(90, () => thigh.quaternion.set(0, 0, Math.sin(CROSSED / 2), Math.cos(CROSSED / 2)))
  const [left, right] = ([-1, 1] as const).map((side) => ragdoll.part('calf', side).index)
  return centreOf(ragdoll, left).x - centreOf(ragdoll, right).x
}

test('its parts meet each other but where its make keeps them apart, and none does with `selfCollision` false: a leg turned in across the other is stopped by it, or goes through it', async () => {
  const [met, apart] = [await crossing(true), await crossing(false)]
  assert.ok(met < 0, `stopped by its right leg, its left calf ${met.toFixed(3)} m across it`)
  assert.ok(apart > 0.06, `through its right leg, its left calf ${apart.toFixed(3)} m past it`)
})

test('the pairs its make keeps apart are read: each part and its parent, two whose capsules overlap at rest, never its calves — which meet, above —, and every pair with `selfCollision` false (no module)', () => {
  const { ragdoll } = ragdollPage().place()
  /** Its pairs kept apart, each by its two ranks, the lower first. */
  const apart = () => new Set(ragdoll.partsApart.map(([a, b]) => `${a.index}-${b.index}`))
  const pair = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`
  const made = apart()
  ragdoll.asset.parts.forEach(({ parent, role }, k) => {
    if (parent >= 0) assert.ok(made.has(pair(parent, k)), `its ${role} and its parent`)
  })
  const [left, right] = [ragdoll.part('calf', -1).index, ragdoll.part('calf', 1).index]
  assert.ok(!made.has(pair(left, right)), 'its calves, apart at rest, meet')
  // Its left forearm's capsule 6 m across: it overlaps every other part at rest.
  const arm = ragdoll.part('lowerArm', -1).index
  const parts = ragdoll.asset.parts.map((part, k) => (k === arm ? { ...part, radius: 3 } : part))
  ragdoll.setAsset({ ...ragdoll.asset, parts })
  const grown = apart()
  ragdoll.parts.forEach(({ index, role }) => {
    if (index !== arm) assert.ok(grown.has(pair(arm, index)), `its grown forearm and its ${role}`)
  })
  ragdoll.selfCollision = false
  const count = ragdoll.parts.length
  assert.equal(apart().size, (count * (count - 1)) / 2, 'none meeting: every pair')
})

test('a part torn off meets the body it left: no pair of it and a part it left is kept apart, its parts meeting or not (no module)', () => {
  const { ragdoll } = ragdollPage().place()
  const forearm = ragdoll.part('lowerArm', 1)
  ;(ragdoll as RagdollHandle)._told(RAGDOLL_STATUS.torn, 0, 1 << forearm.index)
  for (const meet of [true, false]) {
    ragdoll.selfCollision = meet
    const torn = ragdoll.partsApart.filter(([a, b]) => a === forearm || b === forearm)
    assert.deepEqual(
      torn.map(([a, b]) => `${a.role}-${b.role}`),
      [],
      `selfCollision ${meet}`,
    )
  }
  assert.ok(ragdoll.partsApart.length > 0, 'the parts it left kept apart still, with none meeting')
})

/** One frame of `world`, its step's events told through `contacts` (`tellContacts`); the count of
 *  its blows told (`EVENT.struck`). */
function heardFrame(world: World, contacts: ReturnType<typeof contactsOf>) {
  world.run(1)
  tellContacts(world, contacts)
  return events(world.jolt).filter(([type]) => type === EVENT.struck).length
}

test('a part on overlap with a static body passes into it: that body hears its enter, naming the part, never a contact of it, while the parts that block touch it for real', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.part('head').collision = { profile: 'Ragdoll', responses: { worldStatic: 'overlap' } }
  const heard: string[] = []
  for (const name of ['enter', 'contact'] as const)
    world.ground.physics!.on(name, ({ part }) => heard.push(`${name} ${part?.role ?? 'none'}`))
  const contacts = contactsOf(world)
  world.run(10)
  ragdoll.fall()
  for (let f = 0; f < 120; f++) heardFrame(world, contacts)
  assert.ok(heard.includes('enter head'), `its head passed into the ground, named: ${heard}`)
  assert.ok(!heard.includes('contact head'), `never a contact of its head: ${heard}`)
  assert.ok(heard.includes('contact pelvis'), `its pelvis lies on it for real: ${heard}`)
})

/** A standing active humanoid struck on the head by a 4 kg ball at 9 m/s, a page listening for its
 *  blows (`on('struck')`) or not: the blows the module wrote (`EVENT.struck`), and those told —
 *  the part, and whether the ball struck it. The ball comes at its head's capsule's centre: its
 *  part's place is its joint at the neck, where the chest's capsule, the wider, tops out level with
 *  the head's bottom — a ball aimed there, a few centimetres lower for its fall, meets the chest
 *  first. */
async function struckOnTheHead(listens: boolean) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  const at = centreOf(ragdoll, ragdoll.part('head').index)
  const ball = new Mesh(sphere(0.115), new Material('meshStandard'))
  ball.position.set(at.x, at.y, at.z + 1)
  ball.physics = { type: 'dynamic', mass: 4, ccd: true }
  const told: string[] = []
  if (listens) ragdoll.on('struck', (part, by) => told.push(`${part.role} ${by === ball}`))
  world.scene.add(ball)
  world.touch()
  world.run(1)
  ball.physics!.velocity.set(0, 0, -9)
  const contacts = contactsOf(world)
  let written = 0
  for (let f = 0; f < 60; f++) written += heardFrame(world, contacts)
  return { written, told }
}

test("a moving body's blow its reflexes answer is told with the part and what struck it, and written only while a page listens", async () => {
  const quiet = await struckOnTheHead(false)
  assert.equal(quiet.written, 0, 'none listens: no blow written')
  const { written, told } = await struckOnTheHead(true)
  assert.ok(written > 0 && told.length === written, `each blow written told once (${told})`)
  assert.equal(told[0], 'head true', `its head struck first, by the ball (${told})`)
})
