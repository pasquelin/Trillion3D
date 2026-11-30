import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_MODE,
  RAGDOLL_STATUS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { gap, ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { block, centreOf, made, personJoints, target, tipOf } from './ragdollBehaviour.fixture.ts'
import { rankOf } from './ragdollBehaviourBody.fixture.ts'
import { FELLS, heard, shove, standing } from './ragdollReflexes.fixture.ts'
import { demote } from './ragdollLod.ts'
import type { Made } from './ragdollMade.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

test('past its budget, the level of detail lets the farthest ragdoll go, and takes it back', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = world.place(0, 0).ragdoll,
    far = world.place(0, -30).ragdoll
  near.mode = far.mode = 'active'
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [false, true], 'one simulated: the nearer')
  // Let go, an active ragdoll is moved by the animation: kinematic, still, it sleeps.
  world.view.eye = [0, 1.5, -36]
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [true, false], 'the eye moved: the other')
  const awake = world.jolt.active()
  assert.ok(awake <= far.parts.length, `one ragdoll's bodies awake at most (${awake})`)
  near.fall()
  far.fall()
  world.run(5)
  assert.ok(near.demoted && !far.demoted, 'a limp one past the budget is let go too')
  world.view.reach = 3
  world.run(5)
  assert.ok(near.demoted && far.demoted, 'beyond the simulation range, every one is let go')
})

test('an active ragdoll off its balance keeps its place in the budget though another stands nearer the eye: let go of, the animation would undo its fall', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = world.place(0, 0).ragdoll,
    far = world.place(0, -30).ragdoll
  near.mode = far.mode = 'active'
  const told = heard(near)
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [false, true], 'one simulated: the nearer')
  shove(near, [0, 0, 1], FELLS)
  for (let frames = 0; frames < 60 && !told.includes('lostBalance'); frames++) world.run(1)
  assert.ok(told.includes('lostBalance'), `shoved, it lost its balance (${told})`)
  // The eye goes over to the other one, nearer now: the budget's one place would be its own.
  world.view.eye = [0, 1.5, -36]
  world.run(240)
  assert.ok(near.fallen, `it fell where it was shoved (${told})`)
  assert.deepEqual([near.demoted, far.demoted], [false, true], 'down, it keeps its place')
  // Past the simulation range it is let go of as any other: the one within it takes the place.
  world.view.reach = 10
  world.run(5)
  assert.deepEqual([near.demoted, far.demoted], [true, false], 'past the range, the other')
})

/** What the level of detail reads of an active ragdoll (`demote`): what the module told of it,
 *  how far along z its animation stands and — `sway` farther — its body, whether it was simulated
 *  at the last frame, whether its get-up is on, and whether an act that keeps it down is held. */
function read(
  z: number,
  status: number,
  { sway = 0, simulated = true, getUp = 1, down = false } = {},
) {
  return {
    ragdoll: { mode: 'active', _status: status, reflexes: { getUp }, _acts: { down } },
    mode: simulated ? RAGDOLL_MODE.active : RAGDOLL_MODE.animated,
    grounded: false,
    demoted: !simulated,
    pose: { part: (_part: number, bodies: boolean) => ({ p: [0, 0, bodies ? z + sway : z] }) },
  } as unknown as Made
}
/** A ragdoll standing on its clip `z` along, let go of at the last frame. */
const letGoAt = (z: number) => read(z, 0, { simulated: false })
/** Which of `list` a pass of the level of detail lets go of, for an eye at the origin that sees
 *  10 m and a budget of one. */
function letGo(...list: Made[]) {
  demote(list, [0, 0, 0], 10, 1)
  return list.map((made) => made.demoted)
}

test("past the eye's reach a ragdoll off its feet holds no place: one within it takes the budget's in that very pass", () => {
  assert.deepEqual(letGo(read(30, RAGDOLL_STATUS.fallen), read(5, 0)), [true, false])
})

test('carried, hanging or seated, a ragdoll keeps its place as one that falls does, though another stands nearer the eye', () => {
  for (const state of ['fallen', 'carried', 'hanging', 'seated'] as const)
    assert.deepEqual(letGo(read(8, RAGDOLL_STATUS[state]), letGoAt(5)), [false, true], state)
})

test('kept down at rest — its get-up off, an act that keeps it down held, its body with nothing to stand on — a ragdoll keeps no place: the nearer one takes it', () => {
  const { fallen, rested, passive } = RAGDOLL_STATUS
  const lying = fallen | rested
  assert.deepEqual(letGo(read(8, lying, { getUp: 0 }), letGoAt(5)), [true, false], 'its get-up off')
  assert.deepEqual(letGo(read(8, lying, { down: true }), letGoAt(5)), [true, false], 'held down')
  assert.deepEqual(letGo(read(8, lying | passive), letGoAt(5)), [true, false], 'passive')
  assert.deepEqual(letGo(read(8, lying), letGoAt(5)), [false, true], 'its get-up to come')
  assert.deepEqual(letGo(read(8, fallen, { getUp: 0 }), letGoAt(5)), [false, true], 'falling still')
})

test('standing with a part torn off, a ragdoll is measured where its animation stands as any on its clip: its body shoved past the next one, it is not let go of', () => {
  assert.deepEqual(letGo(read(5, RAGDOLL_STATUS.torn, { sway: 0.3 }), letGoAt(5.1)), [false, true])
})

test('off its balance a ragdoll is measured at its body and keeps its place there; let go of, where its animation stands', () => {
  assert.deepEqual(letGo(read(5, RAGDOLL_STATUS.lost, { sway: 0.3 }), letGoAt(5.1)), [false, true])
  // Let go of, its animation nearer than the one simulated: it is taken back.
  assert.deepEqual(letGo(read(5, 0, { sway: 0.3, simulated: false }), read(5.1, 0)), [false, true])
})

test('shoved, an active ragdoll two centimetres nearer the eye than the next one is not let go of before its balance is told lost: on its feet it is measured where its animation stands', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = world.place(-1, 0).ragdoll,
    next = world.place(1.1, 0).ragdoll
  near.mode = next.mode = 'active'
  const told = heard(near)
  world.run(30)
  assert.deepEqual([near.demoted, next.demoted], [false, true], 'one simulated: the nearer')
  // Away from the eye: the shove takes its body past the next one's distance within a frame, and
  // the module tells its balance lost some frames later.
  shove(near, [0, 0, -1], FELLS)
  let letGo = 0
  for (let frames = 0; frames < 240; frames++) {
    world.run(1)
    if (near.demoted) letGo++
  }
  assert.equal(letGo, 0, `never let go of (${told})`)
  assert.ok(near.fallen, `it fell (${told})`)
})

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** How far a limp ragdoll at rest after its fall moves once `wake` woke it, and what it told
 *  again meanwhile. */
async function woken(wake: (world: World, ragdoll: Ragdoll) => void) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  world.run(600)
  assert.ok(ragdoll.settled, `it came to rest (${told})`)
  const lying = ragdoll.parts.map(({ position }) => [...position.elements])
  const fell = told.length
  wake(world, ragdoll)
  world.run(240)
  const moved = ragdoll.parts.map(({ position }, k) => gap(position.elements, lying[k]))
  return { moved: maxOf(moved), again: told.slice(fell) }
}

test('a limp ragdoll let go of and taken back lies on where it rested, its fall told once', async () => {
  // Any drive asked anew wakes a body at rest, which settles by a hair: its strength.
  const nudged = await woken((world, ragdoll) => {
    ragdoll.strength = 1.5
    world.run(30)
    ragdoll.strength = 1
  })
  const taken = await woken((world, ragdoll) => {
    world.view.reach = 3
    world.run(30)
    assert.ok(ragdoll.demoted, 'beyond the simulation range, let go of: asleep where it lies')
    world.view.reach = 1000
  })
  assert.deepEqual([...taken.again, ...nudged.again], [], 'its fall is not told again')
  const [moved, settles] = [taken.moved, nudged.moved]
  assert.ok(moved < settles + 1e-3, `it lies where it rested (${moved} m; woken, ${settles} m)`)
})

/** How far past its right hand's tip a box of 0.1 m stands, m: 2 cm clear of it. */
const RAIL_PAST = 0.07

/** A standing active humanoid with a box of 0.1 m `RAIL_PAST` past its right hand's tip — static,
 *  or dynamic of `mass` kg —, welded to that hand when `welded`; then let go limp past the
 *  simulation range in one drive: paused by the level of detail, asleep where it stands. */
async function pausedBeside(mass = 0, welded = false) {
  const { world, ragdoll } = await standing()
  const hand = ragdoll.part('lowerArm', 1)
  const tip = tipOf(ragdoll, hand.index)
  const box = block(world, [0.1, 0.1, 0.1], [tip.x + RAIL_PAST, tip.y, tip.z], mass)
  const weld = welded ? joint.fixed(hand, box, { collide: false }) : null
  if (weld) world.wanted.add(weld)
  world.touch()
  world.run(30)
  ragdoll.fall()
  world.view.reach = 3
  world.run(10)
  assert.ok(ragdoll.demoted, 'beyond the simulation range, it was let go of')
  return { world, ragdoll, box, weld }
}

// Realism: a body the level of detail paused waits as it was, whatever the page unjoints from it —
// woken, nothing would drive it and it would fall.
test('paused by the level of detail, its hand unwelded from a rail: it sleeps on where it stood', async () => {
  const { world, ragdoll, weld } = await pausedBeside(0, true)
  const pelvis = new Vector3().copy(ragdoll.parts[0].position)
  world.wanted.delete(weld!)
  world.touch()
  world.run(60)
  const moved = ragdoll.parts[0].position.distanceTo(pelvis)
  assert.ok(moved <= 0.001, `unwelded asleep, its pelvis moved ${moved.toFixed(4)} m`)
})

/** How far `ragdoll`'s parts move over `frames` frames of `world`, at most, m. */
function stirred(world: World, ragdoll: Ragdoll, frames: number) {
  const parts = ragdoll.parts.map((part) => new Vector3().copy(part.position))
  world.run(frames)
  return maxOf(ragdoll.parts.map((part, k) => part.position.distanceTo(parts[k])))
}

// Realism: what the page hangs from a hand the level of detail paused waits with it; struck, it
// goes alone — its joint would wake the hand, and the body would fall with nothing to drive it.
test('paused by the level of detail, a 1 kg box welded to its hand struck: the body sleeps on where it stood', async () => {
  const { world, ragdoll, box } = await pausedBeside(1, true)
  world.writer.impulse(box.physics!._index, [0, 2, 0])
  const moved = stirred(world, ragdoll, 60)
  assert.ok(moved <= 0.001, `its box struck asleep, a part moved ${moved.toFixed(4)} m`)
})

// Realism: a body taken out of the world wakes what rested on it (`removeBody`), but not a body the
// level of detail paused beside it — woken, it would fall with nothing to drive it.
test('paused by the level of detail, a block beside its hand taken out of the world: the body sleeps on where it stood', async () => {
  const { world, ragdoll, box: beside } = await pausedBeside()
  world.scene.remove(beside)
  world.touch()
  const moved = stirred(world, ragdoll, 60)
  assert.ok(moved <= 0.001, `the block gone, a part moved ${moved.toFixed(4)} m`)
})

/** Where the other ragdoll stands: its right forearm before the first's right shoulder. The eye
 *  3 m past the first, on the line from the other through it, 0.5 m up — as far from each one's
 *  root as from its pelvis —, seeing `SEEN` m: the first simulated, the other let go of. */
const OTHER_AT = [-0.3, 0, -0.45]
const EYE = new Vector3(0.3, 0, 0.45)
  .normalize()
  .multiplyScalar(3)
  .add(new Vector3(0, 0.5, 0))
const SEEN = 3.3

test("a ragdoll gripping another's forearm, that one let go limp past the simulation range: the grip wakes none of it", async () => {
  const world = await ragdollWorld()
  world.view.eye = EYE.toArray()
  const a = made(world, [0, 0, 0], { asset: personJoints })
  const b = made(world, OTHER_AT, { asset: personJoints })
  for (const { ragdoll } of [a, b]) {
    ragdoll.reflexes = { getUp: 0 }
    ragdoll.mode = 'active'
  }
  world.run(30)
  const forearm = rankOf(b.ragdoll, 'lowerArm', 1)
  const side = new Vector3(0, 0, b.ragdoll.asset.parts[forearm].radius)
  const point = centreOf(b.ragdoll, forearm).add(side).toArray()
  const body = b.ragdoll.parts[forearm]._engine
  target(world, a.id, 'grab', RAGDOLL_HAND.right | RAGDOLL_HAND.on, point, { body })
  for (let f = 0; f < 90 && !a.ragdoll.is('gripping'); f++) world.run(1)
  assert.ok(a.ragdoll.is('gripping'), 'it never gripped the forearm')
  b.ragdoll.fall()
  world.view.reach = SEEN
  world.run(10)
  assert.ok(b.ragdoll.demoted && !a.ragdoll.demoted, 'the other alone let go of')
  const moved = stirred(world, b.ragdoll, 60)
  assert.ok(moved <= 0.001, `gripped asleep, a part of the other moved ${moved.toFixed(4)} m`)
})

test('a ragdoll the level of detail sorted, disposed and taken out, is kept by nothing of it (no module)', async () => {
  const page = ragdollPage()
  const gone = (() => {
    const { ragdoll, model } = page.place()
    ragdoll.mode = 'active'
    page.frame()
    ragdoll.dispose()
    page.scene.remove(model)
    page.frame()
    return new WeakRef(ragdoll)
  })()
  page.frame()
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'collected')
})
