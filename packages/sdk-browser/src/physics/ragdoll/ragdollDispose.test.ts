import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { localOf, ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { makeRagdoll } from './ragdollCode.ts'

test('dispose frees every body of a ragdoll and gives its bones back to the animation', async () => {
  const world = await ragdollWorld({ bodies: 16 })
  world.run(1)
  const ground = world.bodies.count.bodies
  const { ragdoll, model } = world.place()
  world.run(2)
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.equal(world.bodies.count.bodies, ground + ragdoll.parts.length, 'a body a part')
  ragdoll.fall()
  world.run(60)
  ragdoll.dispose()
  world.run(2)
  assert.equal(world.bodies.count.bodies, ground, 'every part let go of')
  assert.equal(world.jolt.active(), 0, 'nothing of it simulates')
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
  // Its slots serve again: 16 bodies hold the ground and one ragdoll at a time, never two.
  for (let i = 0; i < 2; i++) {
    const again = world.place(2 * i + 2, 0).ragdoll
    again.fall()
    world.run(60)
    assert.ok(again.parts[0].position.y < 0.95, 'a new ragdoll falls in the freed slots')
    again.dispose()
    world.run(1)
  }
  assert.equal(world.bodies.count.bodies, ground)
})

test('a root holds one ragdoll: a second is refused until the first is disposed (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, model, asset } = page.place()
  assert.throws(() => makeRagdoll(model), /has a ragdoll/)
  assert.throws(() => makeRagdoll(model, asset), /has a ragdoll/)
  page.frame()
  assert.notEqual(ragdoll.parts[0]._engine, -1, 'the first is made')
  ragdoll.dispose()
  const again = makeRagdoll(model)
  page.frame()
  assert.notEqual(again.parts[0]._engine, -1, 'disposed, another is made on its root')
})

test('a ragdoll whose root is destroyed goes with it: none lists it, nothing keeps it (no module)', async () => {
  const page = ragdollPage()
  const gone = (() => {
    const { ragdoll, model } = page.place()
    page.frame()
    model.destroy()
    page.frame()
    return new WeakRef(ragdoll)
  })()
  page.frame()
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'collected')
})

test('a ragdoll its make fails on is told and left out, nothing of it kept; the others are made (no module)', () => {
  const told: EngineError[] = []
  const page = ragdollPage({}, (error) => told.push(error as EngineError))
  const { model } = humanoid()
  page.scene.add(model)
  const wrong = makeRagdoll(model, null, { collision: { profile: 'Nope' as never } })
  const good = page.place(2, 0).ragdoll
  page.frame()
  assert.deepEqual(
    told.map(({ code }) => code),
    ['COLLISION_PROFILE'],
  )
  assert.equal(wrong.parts[0]._engine, -1, 'left out')
  assert.notEqual(good.parts[0]._engine, -1, 'the other made')
  assert.equal(page.bodies.count.bodies, good.parts.length, 'no slot of it kept')
})

test("a ragdoll on a model the page lets go of, neither disposed nor destroyed — a closed world's —, goes with it (no module)", async () => {
  const gone = (() => {
    const page = ragdollPage()
    const { ragdoll, model } = page.place()
    page.frame()
    return [new WeakRef(ragdoll), new WeakRef(model)]
  })()
  assert.ok(
    await collectUntil(() => gone.every((held) => !held.deref())),
    'its model and it collected',
  )
})
