import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
  RAGDOLL_STATUS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

const { teetering, overWall, kneeling, lost, gripping, fallen, asleep, stumbling } = RAGDOLL_STATUS

/** A limp ragdoll made on the page; `made()` makes it again after a change and names its id. */
function limp() {
  const page = ragdollPage()
  const placed = page.place()
  placed.ragdoll.mode = 'limp'
  const made = () => {
    page.frame()
    return ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  }
  /** A tick's state of the ragdoll `id` telling `status`, as the worker hands it. */
  const tick = (id: number, status: number) => {
    const parts = placed.ragdoll.parts.length
    const words = new Uint32Array(RAGDOLL_STATE_WORDS + parts * PART_POSE_WORDS)
    const floats = new Float32Array(words.buffer)
    words.set([id, parts, status])
    for (let k = 0; k < parts; k++) floats[RAGDOLL_STATE_WORDS + k * PART_POSE_WORDS + 6] = 1
    page.ragdolls.receive({ words, befores: null }, 1)
  }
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

test("'grabbed' as a grip begins, 'released' as the last lets go: a remake tells neither", () => {
  const { ragdoll, asset, made, tick, told } = limp()
  let id = made()
  ragdoll.grab({ x: 0, y: 2, z: 0 })
  tick(id, gripping)
  tick(id, gripping)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed'], true])
  ragdoll.setAsset(asset)
  id = made()
  tick(id, RAGDOLL_STATUS.reaching)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed'], true], 'its new bodies reach again')
  tick(id, gripping)
  assert.deepEqual(told, ['grabbed'], 'gripping again: not told again')
  tick(id, 0)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed', 'released'], false])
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
