import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_SHOT_ARMS,
  RAGDOLL_SHOT_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { physicsOverlap } from '../overlap.ts'
import { physicsRaycast } from '../raycast.ts'
import type { PhysicsSession } from '../session/session.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { placed } from './ragdollReach.fixture.ts'
import { ofOp, taken, type Written } from './ragdollWords.fixture.ts'

/** The ranks of the first command of each of `ops` among `written`. */
const ranks = (written: readonly Written[], ...ops: number[]) =>
  ops.map((op) => written.findIndex((command) => command.op === op))

test('a hit in the frame its mode changes is written after the drive that simulates its parts', () => {
  const { page, ragdoll } = placed()
  ragdoll.mode = 'active'
  // Inside the chest's capsule, its centre 0.15 m above its joint.
  const point = { x: 0, y: 1.5, z: 0 }
  const part = ragdoll.hit(point, { x: 0, y: 0, z: -40 })
  page.frame()
  const written = taken(page.writer)
  const [drive, impulse] = ranks(written, OP.ragdollDrive, OP.impulseAt)
  assert.ok(drive >= 0 && impulse > drive, `the drive at ${drive}, the impulse at ${impulse}`)
  const { words, floats } = written[impulse]
  assert.equal(part.role, 'chest')
  assert.equal(words[1], part._engine & BODY_INDEX, "the struck part's body")
  assert.deepEqual([...floats.subarray(2, 8)], [0, 0, -40, point.x, point.y, point.z])
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.impulseAt), [], 'written once')
})

test("a push of no point — a staged drop's run — is written as a plain impulse at the part's centre of mass, no blow its reflexes answer", () => {
  const { page, ragdoll } = placed()
  ragdoll.mode = 'active'
  const pelvis = ragdoll.parts[0]
  ;(ragdoll as RagdollHandle)._strike(pelvis.index, null, [0, 0, -40], null)
  page.frame()
  const written = taken(page.writer)
  assert.deepEqual(ofOp(written, OP.impulseAt), [], 'no hit')
  const [push] = ofOp(written, OP.impulse)
  assert.equal(push?.words[1], pelvis._engine & BODY_INDEX, "the part's body")
  assert.deepEqual([...push.floats.subarray(2, 5)], [0, 0, -40], 'its momentum')
})

test('a hit before the ragdoll is made is written once it is, after its first drive', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'limp'
  ragdoll.hit({ x: 0, y: 1.5, z: 0 }, { x: 10, y: 0, z: 0 })
  page.frame()
  const written = taken(page.writer)
  const [made, drive, impulse] = ranks(written, OP.ragdoll, OP.ragdollDrive, OP.impulseAt)
  assert.ok(made >= 0 && drive > made && impulse > drive, `${made}, ${drive}, ${impulse}`)
  assert.deepEqual([...written[impulse].floats.subarray(2, 5)], [10, 0, 0])
})

test('let go by the level of detail, a limp ragdoll takes no hit: none written, none kept for later', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'limp'
  // Beyond the simulation's reach from the eye: it lies asleep.
  page.view.reach = 1
  page.frame()
  page.writer.take()
  assert.equal(ragdoll.demoted, true)
  ragdoll.hit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -40 })
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.impulseAt), [], 'none written')
  page.view.reach = 1000
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.impulseAt), [], 'none kept')
})

test('a hit or a shot on a part named strikes that part, wherever its point is nearest; a part not its own is refused', () => {
  const { page, ragdoll } = placed({ mode: 'limp' })
  // Inside the chest's capsule: the chest is the nearest, the head the one named. Parts compared
  // by identity: a part told whole by a failed `equal` is the scene printed.
  const point = { x: 0, y: 1.5, z: 0 },
    head = ragdoll.part('head')
  assert.equal(ragdoll.hit(point, { x: 0, y: 0, z: -40 }).role, 'chest')
  assert.ok(ragdoll.hit(point, { x: 0, y: 0, z: -40 }, head) === head, 'the head named')
  assert.ok(ragdoll.hit(point, { x: 0, y: 0, z: -40 }, head.index) === head, 'its rank named')
  page.frame()
  const struck = ofOp(taken(page.writer), OP.impulseAt).map(({ words }) => words[1])
  const [chest, named] = [ragdoll.part('chest'), head].map((part) => part._engine & BODY_INDEX)
  assert.deepEqual(struck, [chest, named, named])
  assert.equal(ragdoll.shot(point, { x: 0, y: 0, z: -40 }).role, 'chest')
  assert.ok(ragdoll.shot(point, { x: 0, y: 0, z: -40 }, { snap: 1 }, head) === head, 'shot named')
  page.frame()
  const shots = ofOp(taken(page.writer), OP.ragdollShot).map(({ words }) => words[2])
  assert.deepEqual(shots, [ragdoll.part('chest').index, head.index], "each shot's part")
  const other = ragdollPage().place().ragdoll.part('head')
  for (const part of [other, 99, -1, 0.5]) {
    assert.throws(() => ragdoll.hit(point, { x: 0, y: 0, z: -40 }, part), RangeError, String(part))
    assert.throws(() => ragdoll.shot(point, { x: 0, y: 0, z: -40 }, {}, part), RangeError)
  }
  page.frame()
  const queued = taken(page.writer)
  assert.deepEqual(ofOp(queued, OP.impulseAt).concat(ofOp(queued, OP.ragdollShot)), [], 'none')
})

test('a hit refuses a point or an impulse that is not finite, nothing queued', () => {
  const { page, ragdoll } = placed({ mode: 'limp' })
  const at = { x: 0, y: 1, z: 0 }
  for (const [point, impulse] of [
    [{ x: Number.NaN, y: 1, z: 0 }, at],
    [at, { x: 0, y: Infinity, z: 0 }],
  ])
    assert.throws(() => ragdoll.hit(point, impulse), RangeError)
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.impulseAt), [])
})

test('a shot is written after the drive: the part struck, point, impulse, each reaction, the arms', () => {
  const { page, ragdoll } = placed()
  ragdoll.mode = 'active'
  const point = { x: 0, y: 1.5, z: 0 }
  const part = ragdoll.shot(point, { x: 0, y: 0, z: -5 }, { knees: 1, spin: 0, arms: 'brace' })
  const plain = ragdoll.shot(point, { x: 1, y: 0, z: 0 })
  page.frame()
  const written = taken(page.writer)
  const [drive, shot] = ranks(written, OP.ragdollDrive, OP.ragdollShot)
  assert.ok(drive >= 0 && shot > drive, `the drive at ${drive}, the shot at ${shot}`)
  assert.deepEqual(ofOp(written, OP.impulseAt), [], "the module pushes a shot's part itself")
  const [first, second] = ofOp(written, OP.ragdollShot)
  const id = written[drive].words[1]
  assert.deepEqual([...first.words.subarray(0, 3)], [OP.ragdollShot, id, part.index])
  assert.equal(part.role, 'chest')
  // The point, the impulse, then snap, spin, guts, knees and look.
  assert.deepEqual([...first.floats.subarray(3, 14)], [0, 1.5, 0, 0, 0, -5, 1, 0, 1, 1, 1])
  assert.equal(first.words[RAGDOLL_SHOT_WORDS - 1], RAGDOLL_SHOT_ARMS.brace)
  assert.ok(plain === part, 'the same part struck')
  assert.deepEqual([...second.floats.subarray(9, 14)], [1, 0.5, 1, 0, 1], 'the defaults')
  assert.equal(second.words[RAGDOLL_SHOT_WORDS - 1], RAGDOLL_SHOT_ARMS.wound)
})

test("a shot refuses a reaction past 0 to 1 or none of a shot's, arms none of its modes, a number not finite", () => {
  const { page, ragdoll } = placed()
  const at = { x: 0, y: 1, z: 0 }
  assert.throws(() => ragdoll.shot(at, at, { snap: 1.5 }), /shot's snap is a number from 0 to 1/)
  assert.throws(() => ragdoll.shot(at, at, { spin: -0.1 }), RangeError)
  assert.throws(() => ragdoll.shot(at, at, { jump: 1 } as never), /no reaction jump/)
  assert.throws(() => ragdoll.shot(at, at, { arms: 'flail' as never }), /arms are none, wound/)
  assert.throws(() => ragdoll.shot({ x: 0, y: Infinity, z: 0 }, at), RangeError)
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.ragdollShot), [], 'nothing queued')
})

test('a physics ray names the part of a ragdoll it meets, an overlap each part met, the ground none', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  ragdoll.mode = 'active'
  world.run(2)
  const { jolt, bodies } = world
  // The queries of a session, answered by the module in place of its worker.
  const session = {
    cast: async (query: Uint32Array) => jolt.cast(query),
    overlap: async (query: Uint32Array) => jolt.overlap(query),
    objectOf: bodies.slots.objectOf,
    partOf: bodies.slots.partOf,
    engineIdOf: () => -1,
    materialOf: () => -1,
  } as unknown as PhysicsSession
  // A ragdoll's bodies ignore the visibility channel: a ray asks for them by their object type.
  const BODIES = { exact: true, objectTypes: ['physicsBody'] } as const
  const toward = (at: { x: number; y: number; z: number }) =>
    new Ray(new Vector3(at.x, at.y, at.z + 5), new Vector3(0, 0, -1))
  for (const part of [
    ragdoll.part('head'),
    ragdoll.part('calf', -1),
    ragdoll.part('lowerArm', 1),
  ]) {
    const hit = await physicsRaycast(session, toward(centreOf(ragdoll, part.index)), BODIES, 20)
    // Compared by identity: a node told whole by a failed `equal` is the scene printed.
    const met = hit ? (hit.part?.role ?? 'a body of no ragdoll') : 'nothing'
    assert.ok(hit?.object === model && hit.part === part, `${part.role}: it met ${met}`)
    // What a click hands a shot: the part struck is the part the ray met.
    assert.ok(ragdoll.shot(hit.point, { x: 0, y: 0, z: -1 }, {}, hit.part) === part)
  }
  const ground = await physicsRaycast(
    session,
    toward({ x: 3, y: -0.25, z: 0 }),
    { exact: true },
    20,
  )
  assert.ok(ground && !('part' in ground), 'the ground names no part')
  const { hits } = await physicsOverlap(
    session,
    { type: 'sphere', radius: 0.12 },
    { at: ragdoll.part('head').position },
  )
  const met = hits.filter((hit) => hit.object === model).map((hit) => hit.part?.role)
  assert.ok(met.includes('head') && !met.includes('calf'), `met ${met}`)
  assert.ok(
    met.every((role) => role !== undefined),
    'each of its bodies met names its part',
  )
})
