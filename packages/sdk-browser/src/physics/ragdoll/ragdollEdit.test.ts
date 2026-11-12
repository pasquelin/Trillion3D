import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, OP, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_PART_AT,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { gap, localOf, ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

test('setAsset remakes the ragdoll where it lies, the part changed, every body kept', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.fall()
  world.run(300)
  const lying = ragdoll.parts.map(({ position }) => [...position.elements])
  const bodies = world.bodies.count.bodies
  const head = ragdoll.part('head').index
  const parts = ragdoll.asset.parts.map((p, k) => (k === head ? { ...p, radius: 0.14 } : p))
  ragdoll.setAsset({ parts })
  assert.equal(ragdoll.asset.parts[head].radius, 0.14)
  world.run(2)
  assert.equal(world.bodies.count.bodies, bodies, 'made again, as many bodies')
  const moved = maxOf(ragdoll.parts.map(({ position }, k) => gap(position.elements, lying[k])))
  assert.ok(moved < 0.1, `it stays where it lay (${moved.toFixed(3)} m)`)
})

test('a refused asset leaves the ragdoll as it was', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const [asset, parts] = [ragdoll.asset, ragdoll.parts]
  const broken = asset.parts.map((p, k) => (k === 2 ? { ...p, radius: 0 } : p))
  assert.throws(() => ragdoll.setAsset({ parts: broken }), /part 2: radius 0 is not above 0/)
  assert.throws(() => ragdoll.setAsset({ parts: [{ ...asset.parts[0], bone: 99 }] }), RangeError)
  assert.equal(ragdoll.asset, asset)
  assert.equal(ragdoll.parts, parts)
})

test('an asset of other parts: each bone keeps its asks and its place, a new part hangs on', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const arm = ragdoll.part('lowerArm', -1)
  arm.strength = 2.5
  arm.blend = 0.25
  ragdoll.fall()
  world.run(20)
  // Flung, the forearm comes to lie turned away from the animation's turn.
  ragdoll.hit(arm.position, { x: 0, y: 12, z: 12 })
  world.run(300)
  assert.ok(Math.abs(arm.quaternion.w) < 0.9, `the forearm lies turned (${arm.quaternion.w})`)
  const lying = new Map(ragdoll.parts.map(({ bone, position }) => [bone, [...position.elements]]))
  const lowerArm = ragdoll.asset.parts[arm.index]
  const hand = model.skeleton.bones.find(({ name }) => name === 'handL')!.index
  // The head goes, a hand comes under the lower arm: the parts after the head move up one rank.
  const head = ragdoll.part('head').index
  const kept = ragdoll.asset.parts.filter((_, k) => k !== head)
  const rank = (k: number) => (k > head ? k - 1 : k)
  const parts: RagdollAsset['parts'] = [
    ...kept.map((p) => ({ ...p, parent: p.parent < 0 ? -1 : rank(p.parent) })),
    { ...lowerArm, bone: hand, parent: rank(arm.index), center: [-0.08, 0, 0], halfHeight: 0 },
  ]
  const bodies = world.bodies.count.bodies
  ragdoll.setAsset({ parts })
  assert.equal(ragdoll.parts.length, parts.length)
  const moved = ragdoll.part('lowerArm', -1)
  assert.deepEqual([moved.index, moved.strength, moved.blend], [rank(arm.index), 2.5, 0.25])
  const added = ragdoll.parts.at(-1)!
  assert.deepEqual([added.bone, added.strength, added.blend], [hand, 1, 1], 'a new part: defaults')
  world.run(1)
  assert.equal(world.bodies.count.bodies, bodies, 'a body gone, a body come')
  for (const { bone, position } of ragdoll.parts.slice(0, -1))
    assert.ok(gap(position.elements, lying.get(bone)!) < 0.1, `bone ${bone} stays where it lay`)
  // In the forearm's frame, the hand stands where the animation holds it: 0.25 m along its -x.
  const inForearm = added.position
    .clone()
    .sub(moved.position)
    .applyQuaternion(moved.quaternion.clone().invert())
  const off = gap(inForearm.elements, [-0.25, 0, 0])
  assert.ok(off < 0.05, `the hand hangs at the forearm's end (${off.toFixed(3)} m off)`)
  assert.ok(added.position.y < 0.5, `on the ground with its arm (${added.position.y.toFixed(3)})`)
})

test('a hit between setAsset and the next frame reaches no other body', async () => {
  const world = await ragdollWorld()
  // A crate 3 m off, in the first body slot: the ground after it.
  const ground = world.scene.children[0]
  world.scene.remove(ground)
  const crate = new Mesh(box(0.5, 0.5, 0.5), new Material('meshStandard'))
  crate.position.set(3, 0.25, 0)
  crate.physics = { mass: 10 }
  world.scene.add(crate, ground)
  const { ragdoll, model } = world.place()
  world.run(60)
  // A hand comes under the forearm; hit at once, before the frame makes the ragdoll again.
  const arm = ragdoll.part('lowerArm', -1).index
  const hand = model.skeleton.bones.find(({ name }) => name === 'handL')!.index
  const added = { bone: hand, parent: arm, center: [-0.08, 0, 0], halfHeight: 0 } as const
  ragdoll.setAsset({ parts: [...ragdoll.asset.parts, { ...ragdoll.asset.parts[arm], ...added }] })
  assert.equal(ragdoll.hit({ x: -0.08, y: 0, z: 0 }, { x: 0, y: 200, z: 0 }).bone, hand)
  const slot = crate.physics!._index
  for (let f = 0; f < 10; f++) {
    world.frame()
    const count = world.step()
    const words = world.jolt.poses(count)
    for (let r = 0; r < count; r++)
      assert.notEqual(words[r * POSE_WORDS] & BODY_INDEX, slot, 'the crate moved')
    world.receive()
  }
})

test('a new root hangs from the first part a body framed, as the animation holds it', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  ragdoll.fall()
  world.run(300)
  const arm = ragdoll.part('lowerArm', -1)
  const [at, turn] = [arm.position.clone(), arm.quaternion.clone()]
  const lowerArm = ragdoll.asset.parts[arm.index]
  const hand = model.skeleton.bones.find(({ name }) => name === 'handL')!.index
  // An asset of two parts: the hand, unframed, its root; the forearm, framed, under it.
  ragdoll.setAsset({
    parts: [
      { ...lowerArm, bone: hand, parent: -1, center: [-0.08, 0, 0], halfHeight: 0 },
      { ...lowerArm, parent: 0 },
    ],
  })
  world.hold()
  const [root, forearm] = ragdoll.parts
  assert.ok(gap(forearm.position.elements, at.elements) < 1e-3, 'the forearm where it lay')
  const inForearm = root.position.clone().sub(at).applyQuaternion(turn.clone().invert())
  const off = gap(inForearm.elements, [-0.25, 0, 0])
  assert.ok(off < 1e-3, `the hand at the forearm's end (${off.toFixed(4)} m off)`)
})

test("animated again, it is back on the animation at once, a paused world's too: the simulation stops", async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  world.run(2)
  const standing = ragdoll.parts.map(({ position }) => [...position.elements])
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  ragdoll.strength = 2
  ragdoll.parts[1].blend = 0.5
  ragdoll.fall()
  world.run(300)
  assert.ok(ragdoll.parts[0].position.y < 0.5, 'it lies')
  const bodies = world.bodies.count.bodies
  // The editor's simulation stops: the world paused, its frames step nothing.
  ragdoll.mode = 'animated'
  world.hold()
  assert.equal(world.bodies.count.bodies, bodies, 'the same bodies')
  ragdoll.parts.forEach(({ position }, k) =>
    assert.ok(gap(position.elements, standing[k]) < 1e-6, `part ${k} stands as animated`),
  )
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
  assert.ok(!ragdoll.fallen && !ragdoll.settled)
  assert.deepEqual([ragdoll.strength, ragdoll.parts[1].blend], [2, 0.5], 'its asks kept')
  // Simulated again, it starts from rest where the animation stands, not where it lay.
  ragdoll.fall()
  world.run(1)
  const drop = standing[0][1] - ragdoll.parts[0].position.y
  assert.ok(
    Math.abs(drop) < 0.01,
    `its pelvis starts from rest where it stood (${drop.toFixed(4)} m)`,
  )
})

test("set 'animated' and made again in one frame, its bodies are made on the animation, not where it lay (no module)", () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  ragdoll.mode = 'limp'
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  page.tick(id, ragdoll, 0, [0, -0.5, 0])
  page.frame()
  assert.ok(Math.abs(ragdoll.parts[0].position.y - 0.5) < 1e-6, 'it lies')
  ragdoll.mode = 'animated'
  ragdoll.setAsset(asset)
  page.frame()
  const [made] = ofOp(taken(page.writer), OP.ragdoll)
  const pelvis = made.floats[RAGDOLL_WORDS + RAGDOLL_PART_AT.now + 1]
  assert.ok(Math.abs(pelvis - 1) < 1e-6, `its pelvis made where the animation holds it (${pelvis})`)
})

test('its asset is a copy of its own, frozen whole: the page changes it neither through what it gave nor through it (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  const { parts } = ragdoll.asset,
    pelvis = parts[0]
  const read = () => [
    pelvis.radius,
    pelvis.center[1],
    pelvis.joint.twistMax,
    pelvis.joint.position[0],
  ]
  const was = read()
  type Loose = { radius: number; center: number[]; joint: { twistMax: number } }
  const given = asset.parts[0] as unknown as Loose
  given.radius = 0.5
  given.center[1] = 9
  given.joint.twistMax = 1
  assert.deepEqual(read(), was, 'what it was given changed: not its own')
  const own = pelvis as unknown as {
    radius: number
    joint: { twistMax: number; position: number[] }
  }
  assert.throws(() => (own.radius = 0.5), TypeError)
  assert.throws(() => (own.joint.twistMax = 1), TypeError)
  assert.throws(() => (own.joint.position[0] = 1), TypeError)
  assert.throws(() => ((pelvis.center as number[])[1] = 9), TypeError)
  assert.deepEqual(read(), was, 'through it: refused')
})
