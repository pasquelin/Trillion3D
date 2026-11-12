import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { madeIn } from './ragdollWords.fixture.ts'

const { teetering, overWall, kneeling, lost, gripping, fallen, asleep, stumbling } = RAGDOLL_STATUS

/** A limp ragdoll made on the page; `made()` makes it again after a change and names its id;
 *  `tick(id, status, torn)` hands the page a state of it telling `status` and its parts `torn` off,
 *  as the worker does. */
function limp() {
  const page = ragdollPage()
  const placed = page.place()
  placed.ragdoll.mode = 'limp'
  const made = () => madeIn(page).id
  const tick = (id: number, status: number, torn = 0) =>
    page.tick(id, placed.ragdoll, status, undefined, torn)
  return { page, ...placed, made, tick, told: heard(placed.ragdoll) }
}

test('teetering, going over a wall and on its knees are told as their bits rise, once each', () => {
  const { made, tick, told } = limp()
  const id = made()
  tick(id, teetering)
  tick(id, teetering)
  tick(id, overWall | lost | kneeling)
  assert.deepEqual(told, ['teetering', 'lostBalance', 'kneeled', 'overWall'])
  tick(id, 0)
  tick(id, kneeling)
  assert.deepEqual(told.slice(4), ['kneeled'], 'risen again: told again')
})

test("a step and the edge's hold risen in one tick are told as a fall goes: 'stumbled', then 'teetering'", () => {
  const { made, tick, told } = limp()
  tick(made(), teetering | stumbling)
  assert.deepEqual(told, ['stumbled', 'teetering'])
})

test("made again where it lies, it hands its new bodies the status it had and tells neither 'fallen' nor 'settled' again", () => {
  const { page, ragdoll, asset, tick, told } = limp()
  const first = madeIn(page)
  assert.equal(first.status, 0, 'a first make hands none')
  tick(first.id, fallen)
  tick(first.id, fallen | asleep)
  assert.deepEqual(told, ['fallen', 'settled'])
  ragdoll.setAsset(asset)
  const again = madeIn(page)
  assert.equal(again.status, fallen | asleep, 'made again where it lies: the status it had')
  assert.ok(ragdoll.fallen && ragdoll.settled, 'still down as its new bodies come')
  // Its new bodies lie on asleep, as the old ones did, and tell it.
  const { id } = again
  tick(id, fallen | asleep)
  assert.deepEqual(told, ['fallen', 'settled'], 'nothing told again')
  tick(id, 0)
  tick(id, fallen)
  assert.deepEqual(told, ['fallen', 'settled', 'fallen'], 'risen again: told again')
})

test('a part torn off is told once: given back to the animation it stays torn, its fall forgotten, and simulated again nothing is told again', () => {
  const { page, ragdoll, made, tick } = limp()
  const torn: number[] = []
  ragdoll.on('torn', (part) => torn.push(part.index))
  const id = made()
  tick(id, fallen | RAGDOLL_STATUS.torn, 0b100)
  tick(id, fallen | RAGDOLL_STATUS.torn, 0b100)
  assert.deepEqual(torn, [2], 'told once')
  ragdoll.mode = 'animated'
  page.frame()
  assert.ok(
    !ragdoll.fallen && ragdoll.is('torn') && ragdoll.parts[2].torn,
    'torn still, not fallen',
  )
  // The animation moves it; its part torn off, the module still tells where that part lies.
  tick(id, RAGDOLL_STATUS.torn, 0b100)
  ragdoll.mode = 'limp'
  page.frame()
  tick(id, fallen | RAGDOLL_STATUS.torn, 0b100)
  assert.deepEqual(torn, [2], 'simulated again: told no more')
})

test('made again from a new asset, its rig is whole: a part torn off is framed by none and torn no more', () => {
  const { ragdoll, asset, made, tick } = limp()
  const { parts } = ragdoll as RagdollHandle
  tick(made(), RAGDOLL_STATUS.torn, 0b100)
  assert.ok(parts[2].torn && parts[2]._framed)
  ragdoll.setAsset(asset)
  assert.ok(!parts[2].torn && !ragdoll.is('torn'), 'whole again')
  assert.ok(!parts[2]._framed, 'its new body hangs from its parent, not where the limb lay')
})

test('a grip a remake held is let go by a release, and by the ragdoll taken out of the world', () => {
  const { page, ragdoll, model, asset, made, tick, told } = limp()
  let id = made()
  ragdoll.grab({ x: 0, y: 2, z: 0 }, { hands: -1 })
  tick(id, gripping)
  ragdoll.setAsset(asset)
  id = made()
  ragdoll.release()
  tick(id, 0)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed', 'released'], false])
  tick(id, gripping)
  page.scene.remove(model)
  page.frame()
  assert.deepEqual(
    [told, ragdoll.gripping],
    [['grabbed', 'released', 'grabbed', 'released'], false],
  )
})

test('an ask written is answered only by a tick that heard it: a late state of a tick run before it reads it settled no more', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  page.tick(id, ragdoll, asleep)
  assert.ok(ragdoll.is('settled'), 'asleep on its feet: settled')
  ragdoll.fall()
  page.frame()
  // A worker behind hands a tick it ran before the frame's commands came: it heard one fewer.
  page.tick(id, ragdoll, asleep, undefined, 0, page.s.wakes - 1)
  assert.ok(!ragdoll.is('settled'), 'a state from before its fall was written: not settled')
  page.tick(id, ragdoll, asleep)
  assert.ok(ragdoll.is('settled'), 'the state of a tick that heard it: answered')
})
