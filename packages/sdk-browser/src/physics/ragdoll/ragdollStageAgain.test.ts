// A row staged by the engine (`ragdollStage.ts`) about the test humanoid, what it leaves and what
// it gives the body: a drop's run and spin the parts' own momentum, pushed at their centres of mass
// — no blow its reflexes answer —; put on raised ground, let go 'active' standing there, never at
// the speed its bodies were moved up at; a weapon jointed in the right hand as the body stands,
// never where it fell first; a staging disposed lets go of the acts it asked about its scene and
// puts its model back on its ground, and one staged again on the same body — fallen since — reads
// its place and heading from its animation, as the first did. Lengths in metres, a frame one fixed
// step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { centreOf, made, withPerson } from './ragdollBehaviour.fixture.ts'
import { n, reader } from './ragdollBehaviourBody.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { staged, stagingOf } from './ragdollBehaviourStand.fixture.ts'
import { stageBehaviour } from './ragdollStage.ts'
import { stageWorld } from './ragdollStageWorld.fixture.ts'

test("a drop's run and spin are pushes of no point — the parts' own momentum at their centres of mass —, never hits", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const handle = ragdoll as RagdollHandle,
    strike = handle._strike.bind(handle),
    points: (readonly number[] | null)[] = []
  handle._strike = (part, point, impulse, shot) => {
    points.push(point)
    return strike(part, point, impulse, shot)
  }
  const row = {
    ...ragdollBehaviour('landRoll'),
    needs: [{ kind: 'drop', height: 1, run: 1, spin: 1 }],
  } as const
  const staging = stageBehaviour(handle, row, stageWorld(world))
  while (!staging.over) world.run(1)
  assert.ok(!staging.error, String(staging.error))
  const none = points.every((point) => point === null)
  assert.ok(
    points.length > 0 && none,
    `${points.length} pushes, ${points.filter(Boolean).length} hits`,
  )
})

test("a drop's run sends every part off at its speed: each pushed by the mass it is simulated at, held near its parent's, not its flesh's", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const handle = ragdoll as RagdollHandle,
    strike = handle._strike.bind(handle),
    pushes = new Map<number, readonly number[]>()
  handle._strike = (part, point, impulse, shot) => {
    pushes.set(part, impulse)
    return strike(part, point, impulse, shot)
  }
  const row = {
    ...ragdollBehaviour('landRoll'),
    needs: [{ kind: 'drop', height: 1, run: 1 }],
  } as const
  const staging = stageBehaviour(handle, row, stageWorld(world))
  while (!staging.over) world.run(1)
  assert.ok(!staging.error, String(staging.error))
  const masses = partMasses(ragdoll.asset),
    run = ragdoll.measures.leg
  assert.equal(pushes.size, masses.length, 'every part pushed')
  for (const [k, push] of pushes) {
    const speed = Math.hypot(...push) / masses[k]
    assert.ok(Math.abs(speed - run) < 1e-3 * run, `part ${k}: ${n(speed)} m/s, the run ${n(run)}`)
  }
})

/** How far over where its model was put on its scene a staged body's pelvis may rise, m: what its
 *  stance and its ground's springs give — a car's settling on its wheels —, never a launch. */
const ROSE = 0.1

test("put on raised ground — its car's floor, under a teleport's height —, it goes 'active' standing there, never at the speed its bodies were moved up at", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const stood = centreOf(ragdoll, 0).y
  const row = ragdollBehaviour('ejected')
  const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world))
  let highest = stood
  for (let f = 0; f < 60; f++) {
    world.run(1)
    highest = Math.max(highest, centreOf(ragdoll, 0).y)
  }
  const put = stood + staging.scenery.stand
  assert.ok(highest <= put + ROSE, `its pelvis rose to ${n(highest)} m, put at ${n(put)} m`)
})

test("a weapon row's weapon is jointed in the right hand as the body stands, never where it fell first", async () => {
  const { world, ragdoll, object, id } = await staged(ragdollBehaviour('weapon'))
  const read = reader(world, id, [object as Mesh])
  read.run(30)
  const hand = centreOf(ragdoll, ragdoll.part('hand', 1).index)
  const off = read.poses[0].position.distanceTo(hand),
    long = RAGDOLL_STAGING.things.weaponLong.default * ragdoll.measures.leg
  assert.ok(off < long, `its middle ${n(off)} m from the hand's, its length ${n(long)} m`)
})

test('disposed, a staging lets go of what it asked about its scene: a rider its ride, a carrier its carry', async () => {
  for (const [id, act] of [
    ['ejected', 'ride'],
    ['throwObject', 'carry'],
  ] as const) {
    const { world, ragdoll } = await staged(ragdollBehaviour(id))
    assert.ok(ragdoll.acting(act), `${id}: staged, it holds its ${act}`)
    stagingOf(world)!.dispose()
    assert.ok(!ragdoll.acting(act), `${id}: its ${act} let go of with its scene`)
  }
})

test('staged again on the same body, fallen since, its scene is built where the first was: its model back on its ground, its place and heading read from its animation', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  const row = {
    ...ragdollBehaviour('balance'),
    from: 'lying',
    needs: [{ kind: 'ledge', height: 0.3, ahead: 0.2 }],
  } as const
  const stagedOnce = () => {
    const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world))
    while (!staging.over) world.run(1)
    assert.ok(!staging.error, String(staging.error))
    const [ledge] = staging.nodes.get('ledge')!
    return { staging, at: ledge.position.clone(), turn: ledge.quaternion.clone() }
  }
  const first = stagedOnce()
  assert.ok(ragdoll.is('fallen'), 'it lies')
  first.staging.dispose()
  assert.ok(Math.abs(model.position.y) < 1e-9, `its model back on its ground: ${model.position.y}`)
  world.run(30)
  const second = stagedOnce()
  const off = second.at.distanceTo(first.at)
  assert.ok(off < 1e-4, `its ledge ${n(off)} m from the first's`)
  assert.ok(Math.abs(second.turn.dot(first.turn)) > 1 - 1e-6, 'turned as the first')
})
