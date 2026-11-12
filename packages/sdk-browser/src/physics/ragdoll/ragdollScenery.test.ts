// A row's scenery (`ragdollScenery.ts`) with no module: built in the body's own frame at its place
// and sized by its measures, the body standing on the highest of what it stands on, laid in the
// world only once laid — its joints with it —, what starts once staged — the mud's water, a
// platform set off, moved by its node each frame till its row's showing is over — started then, and
// all of it taken away again, the world's water given back. Lengths in metres.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { buildNeed, clearScenery, hangStand, layScenery } from './ragdollScenery.ts'
import { AT, BODY, near, sceneryOf, stubWorld, TURN } from './ragdollScenery.fixture.ts'

test("a ledge is built in the body's own frame, its edge before its soles' front, and laid only once laid", () => {
  const { root, s } = sceneryOf()
  buildNeed(s, { kind: 'ledge', height: 0.5, ahead: 0.1 })
  assert.equal(root.children.length, 0, 'built, not laid')
  assert.ok(Math.abs(s.stand - 0.9) < 1e-12, `it stands on its top: ${s.stand}`)
  layScenery(s)
  const [ledge] = s.nodes.get('ledge')!
  assert.ok(ledge.parent === root, 'laid in the scene')
  // Its middle half a landing behind its edge, which is a leg's tenth past the soles' front: its
  // back, +z of its own frame, is +x in the world.
  const landing = RAGDOLL_STAGING.ground.landing.default * BODY.leg
  const behind = -(BODY.toe + 0.1 * BODY.leg) + landing / 2
  near(ledge.position, new Vector3(AT.x + behind, AT.y + 0.45, AT.z), 'its middle')
  assert.ok(Math.abs(ledge.quaternion.dot(TURN)) > 1 - 1e-12, 'turned with the body')
})

test("a trampoline's spring joins the world once laid; the mud's water is laid once staged, and the scenery's clearing takes all away and gives the world's water back", () => {
  const { root, world, s } = sceneryOf()
  buildNeed(s, { kind: 'trampoline', height: 0.05, give: 0.08, bounce: 0.3 })
  buildNeed(s, { kind: 'mud', height: 0.18, ahead: 0.3, density: 1700, yield: 4000, suction: 8000 })
  assert.equal(world.added.length, 0, 'no joint before it is laid')
  layScenery(s)
  assert.equal(world.added.length, 1, "the bed's spring")
  assert.equal(world.physics.water, null, 'no water before it is staged')
  for (const begin of s.begins) begin()
  assert.ok(
    Math.abs(world.physics.water!.level - (AT.y + 0.18 * BODY.height)) < 1e-12,
    'level with its top',
  )
  assert.equal(world.physics.water!.density, 1700)
  clearScenery(s)
  const out = world.removed.length === world.added.length
  assert.ok(
    out && world.removed.every((item, k) => item === world.added[k]),
    'its spring taken out',
  )
  assert.equal(world.physics.water, null, "the world's water given back")
  assert.equal(root.children.length, 0, 'nothing of it left')
})

test('a platform that sets off is moved by its node each frame once staged, gathering speed along its way, and once its row is over slows to rest and is moved no more', () => {
  const { world, s } = sceneryOf(stubWorld(), 3)
  buildNeed(s, { kind: 'mover', toward: 'front', accel: 1, speed: 2 })
  layScenery(s)
  assert.equal(world.hooks.size, 0, 'nothing runs a frame before it is staged')
  for (const begin of s.begins) begin()
  const [deck] = s.nodes.get('mover')!
  const from = deck.position.clone()
  // Half a second gathering a leg a second each second, along its front — −x in the world —: it
  // went its speed then over the frame's seconds.
  world.frame(0.5)
  near(deck.position, from.clone().add(new Vector3(-0.5 * BODY.leg * 0.5, 0, 0)), 'after 0.5 s')
  // Its row's 3 s over: it slows as it gathered, to rest, and its hook is let go.
  for (let f = 0; f < 10; f++) world.frame(0.5)
  const rest = deck.position.clone()
  assert.equal(world.hooks.size, 0, 'moved no more')
  assert.ok(rest.x < from.x - BODY.leg, `it went its way: ${rest.x - from.x} m`)
})

test('the body stands on the highest of what its needs stand it on: a drop over a trampoline lets it go over the bed', () => {
  const { s } = sceneryOf()
  buildNeed(s, { kind: 'floor' })
  buildNeed(s, { kind: 'drop', height: 0.6 })
  buildNeed(s, { kind: 'trampoline', height: 0.3, give: 0.08, bounce: 0.3 })
  assert.ok(
    Math.abs(s.stand - 0.6 * BODY.height) < 1e-12,
    `let go at the drop's height: ${s.stand}`,
  )
})

test("a platform's near face stands `ahead` legs before the body's place, its top `height` heights over the ground it stands on — a hanging start's stand —, its edge taken hold of a shade onto it", () => {
  const { s } = sceneryOf()
  hangStand(s)
  const stood = RAGDOLL_STAGING.start.hangDrop.default * BODY.height
  buildNeed(s, { kind: 'platform', height: 1.12, ahead: 0.2 })
  const top = stood + 1.12 * BODY.height,
    onto = RAGDOLL_STAGING.ground.onto.default * BODY.leg
  // Its front is −x in the world: its edge's middle `ahead` legs and a shade that way.
  near(s.edge!, new Vector3(AT.x - 0.2 * BODY.leg - onto, AT.y + top, AT.z), 'its edge')
  assert.equal(s.nodes.get('floor')!.length, 1, 'the stand named among the nodes')
})
