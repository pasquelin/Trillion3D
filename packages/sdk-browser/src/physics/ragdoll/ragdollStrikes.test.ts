import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_SHOT_ARMS,
  RAGDOLL_SHOT_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { ofOp, taken, type Written } from './ragdollWords.fixture.ts'

/** The ranks of the first command of each of `ops` among `written`. */
const ranks = (written: readonly Written[], ...ops: number[]) =>
  ops.map((op) => written.findIndex((command) => command.op === op))

test('a hit in the frame its mode changes is written after the drive that simulates its parts', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  page.writer.take()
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
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'limp'
  page.frame()
  page.writer.take()
  // Inside the chest's capsule: the chest is the nearest, the head the one named.
  const point = { x: 0, y: 1.5, z: 0 },
    head = ragdoll.part('head')
  assert.equal(ragdoll.hit(point, { x: 0, y: 0, z: -40 }).role, 'chest')
  assert.equal(ragdoll.hit(point, { x: 0, y: 0, z: -40 }, head), head)
  assert.equal(ragdoll.hit(point, { x: 0, y: 0, z: -40 }, head.index), head)
  page.frame()
  const struck = ofOp(taken(page.writer), OP.impulseAt).map(({ words }) => words[1])
  const [chest, named] = [ragdoll.part('chest'), head].map((part) => part._engine & BODY_INDEX)
  assert.deepEqual(struck, [chest, named, named])
  assert.equal(ragdoll.shot(point, { x: 0, y: 0, z: -40 }).role, 'chest')
  assert.equal(ragdoll.shot(point, { x: 0, y: 0, z: -40 }, { snap: 1 }, head), head)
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
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'limp'
  page.frame()
  page.writer.take()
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
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  page.writer.take()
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
  assert.equal(plain, part)
  assert.deepEqual([...second.floats.subarray(9, 14)], [1, 0.5, 1, 0, 1], 'the defaults')
  assert.equal(second.words[RAGDOLL_SHOT_WORDS - 1], RAGDOLL_SHOT_ARMS.wound)
})

test("a shot refuses a reaction past 0 to 1 or none of a shot's, arms none of its modes, a number not finite", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  page.writer.take()
  const at = { x: 0, y: 1, z: 0 }
  assert.throws(() => ragdoll.shot(at, at, { snap: 1.5 }), /shot's snap is a number from 0 to 1/)
  assert.throws(() => ragdoll.shot(at, at, { spin: -0.1 }), RangeError)
  assert.throws(() => ragdoll.shot(at, at, { jump: 1 } as never), /no reaction jump/)
  assert.throws(() => ragdoll.shot(at, at, { arms: 'flail' as never }), /arms are none, wound/)
  assert.throws(() => ragdoll.shot({ x: 0, y: Infinity, z: 0 }, at), RangeError)
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.ragdollShot), [], 'nothing queued')
})
