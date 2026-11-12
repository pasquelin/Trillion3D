// A ragdoll made again (`setAsset`) after its model was carried, or while the level of detail let
// it go (`ragdollMake.ts` makeMade, framesNow, dropMade; `ragdoll.cpp` pose, `ragdollLying.cpp`
// lieAtRest): an 'active' one whose model was carried past `RAGDOLL_TELEPORT` is made on its
// animation there, as a pose carrying it so far puts it, never dragged across the world by its
// holds; a limp one keeps where it lies; one let go of in mid-fall falls on once taken back, the
// level of detail's sleep no rest. Realism: a body put somewhere else is there at once, and a
// falling body does not hang in the air because its asset was swapped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_STATUS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollMode } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

const { asleep, fallen, lost } = RAGDOLL_STATUS
/** Frames it stands or falls first, and how far its model is carried, m; how far its pelvis may
 *  stand from where it was put, m. */
const SETTLE = 30
const CARRIED = 20
const STOOD = 0.1
/** How high its soles are dropped from, m; frames it is watched once taken back, and how high its
 *  pelvis lies once landed, m at most. */
const HIGH = 6
const LANDS = 120
const LAID = 0.5

/** The RAGDOLL the next frame of `page` writes: the status its bodies are made with, and how far
 *  the farthest part's frame now stands from its target, m. */
function remade(page: ReturnType<typeof ragdollPage>) {
  page.frame()
  const [{ words, floats }] = ofOp(taken(page.writer), OP.ragdoll)
  const offs = Array.from({ length: words[2] }, (_, k) => {
    const now = RAGDOLL_WORDS + k * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.now,
      to = RAGDOLL_WORDS + k * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.target
    const [x, y, z] = [0, 1, 2].map((i) => floats[now + i] - floats[to + i])
    return Math.hypot(x, y, z)
  })
  return { status: words[RAGDOLL_WORDS - 1], off: maxOf(offs) }
}

test("made again after its model was carried: an 'active' one carried 20 m is made on its animation, handed no status; carried 0.5 m, or limp, where its bodies stood (no module)", () => {
  const cases: [RagdollMode, number, boolean][] = [
    ['active', CARRIED, true],
    ['active', 0.5, false],
    ['limp', CARRIED, false],
  ]
  for (const [mode, by, onAnimation] of cases) {
    const page = ragdollPage()
    const { model, ragdoll, asset } = page.place()
    ragdoll.mode = mode
    page.tick(madeIn(page).id, ragdoll, fallen | lost)
    model.position.x += by
    ragdoll.setAsset(asset)
    const { status, off } = remade(page)
    const told = `${mode}, carried ${by} m: made ${n(off)} m from its animation, status ${status}`
    if (onAnimation) assert.ok(off === 0 && status === 0, told)
    else assert.ok(Math.abs(off - by) < 1e-3 && status === (fallen | lost), told)
  }
})

test("a limp ragdoll the level of detail let go of, made again: its new bodies are handed its status but the sleep, which was the level of detail's (no module)", () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  ragdoll.mode = 'limp'
  const { id } = madeIn(page)
  page.view.reach = 1
  page.frame()
  assert.ok(ragdoll.demoted, 'beyond the simulation range, let go of')
  page.tick(id, ragdoll, fallen | asleep)
  ragdoll.setAsset(asset)
  const { status } = remade(page)
  assert.equal(status, fallen, `handed ${status}: its fall kept, its sleep (${asleep}) left out`)
})

test("an 'active' body standing, its model carried 20 m and its asset swapped before the next frame: its pelvis stands there from the first frame on, never dragged across", async () => {
  const world = await ragdollWorld()
  const { model, ragdoll, asset } = world.place()
  ragdoll.mode = 'active'
  world.run(SETTLE)
  const there = ragdoll.parts[0].position.clone()
  there.x += CARRIED
  model.position.x += CARRIED
  ragdoll.setAsset(asset)
  let worst = 0,
    when = 0
  for (let frame = 1; frame <= SETTLE; frame++) {
    world.run(1)
    const off = ragdoll.parts[0].position.distanceTo(there)
    if (off > worst) [worst, when] = [off, frame]
  }
  assert.ok(worst <= STOOD, `its pelvis ${n(worst)} m from where it was put, at frame ${when}`)
})

test('a limp body the level of detail let go of in mid-fall, its asset swapped as it is taken back: it falls on and lands', async () => {
  const world = await ragdollWorld()
  const { model, ragdoll, asset } = world.place()
  model.position.y = HIGH
  ragdoll.fall()
  world.run(SETTLE)
  world.view.reach = 1
  world.run(10)
  const { demoted, fallen: down } = ragdoll
  assert.ok(demoted && down, `let go of: ${demoted}, fallen: ${down}`)
  const held = ragdoll.parts[0].position.y
  ragdoll.setAsset(asset)
  world.view.reach = 1000
  world.run(LANDS)
  const y = ragdoll.parts[0].position.y
  assert.ok(
    y <= LAID,
    `its pelvis ${n(y)} m up ${n(LANDS * STEP)} s on, ${n(held)} m as it was let go of`,
  )
})
