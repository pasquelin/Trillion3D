// A ragdoll made again (`setAsset`) after its model was carried, while the level of detail let it
// go, or in mid-fall (`ragdollMake.ts` makeMade, framesNow, goesOnFrom, dropMade; `ragdoll.cpp`
// pose, make, moveOn, goOn; `ragdollLying.cpp` lieAtRest): an 'active' one whose model was carried
// past its `tuning.body.teleport` is made on its animation there, as a pose carrying it so far puts it,
// never dragged across the world by its holds; a limp one keeps where it lies; one let go of in
// mid-fall falls on once taken back, the level of detail's sleep no rest; one made again as it
// falls goes on from its bodies, at their speed, in its fall's phase, nothing told again. Realism:
// a body put somewhere else is there at once, and a falling body neither hangs in the air nor
// starts its fall anew because its asset was swapped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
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
import { G, STEP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { heard, massCentre } from './ragdollReflexes.fixture.ts'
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
/** How many times as thick each capsule of the asset swapped in mid-fall is, and how high its
 *  centre of mass has come down to as it is, m: some 8 m/s into its fall. */
const THICKER = 1.6
const SWAPPED_AT = 3.5
/** How far its centre's speed over the step it is made again in may stray from its fall's, m/s,
 *  gravity's step added: made still, it would fall at that step's alone, 0.16 m/s. */
const KEPT = 0.5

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

test("how far its model may be carried is its own (tuning.body.teleport): at 0.3 legs, an 'active' one carried 0.5 m is made on its animation (no module)", () => {
  const page = ragdollPage()
  const { model, ragdoll, asset } = page.place()
  ragdoll.mode = 'active'
  ragdoll.tuning = { body: { teleport: 0.3 } }
  page.tick(madeIn(page).id, ragdoll, fallen | lost)
  model.position.x += 0.5
  ragdoll.setAsset(asset)
  const { status, off } = remade(page)
  assert.ok(off === 0 && status === 0, `made ${n(off)} m from its animation, status ${status}`)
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

/** The RAGDOLL the next frame of `page` writes: its id, the engine ids its parts are made in and
 *  the one each goes on from (`RAGDOLL_PART_AT.was`). */
function goesOn(page: ReturnType<typeof ragdollPage>) {
  page.frame()
  const [{ words }] = ofOp(taken(page.writer), OP.ragdoll)
  const parts = Array.from({ length: words[2] }, (_, k) => RAGDOLL_WORDS + k * RAGDOLL_PART_WORDS)
  return {
    id: words[1],
    engines: parts.map((o) => words[o + RAGDOLL_PART_AT.engine]),
    was: parts.map((o) => words[o + RAGDOLL_PART_AT.was]),
  }
}

test('made again where its bodies stood, each part goes on from the body at its bone; a first make, or one made on its animation, from none (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  ragdoll.mode = 'limp'
  const first = goesOn(page)
  assert.ok(
    first.was.every((was) => was === NO_INDEX),
    `a first make from none: ${first.was}`,
  )
  page.tick(first.id, ragdoll, fallen | lost)
  ragdoll.setAsset(asset)
  const again = goesOn(page)
  assert.deepEqual(again.was, first.engines, 'each part from its own body')
  ragdoll.mode = 'animated'
  ragdoll.setAsset(asset)
  const animated = goesOn(page)
  assert.ok(
    animated.was.every((was) => was === NO_INDEX),
    `on its animation: ${animated.was}`,
  )
})

test("an 'active' body made again in mid-fall, its capsules 1.6 times as thick, falls on at its speed: its centre not stopped, its balance's loss and its fall told once", async () => {
  const world = await ragdollWorld()
  const { model, ragdoll, asset } = world.place()
  model.position.y = HIGH
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  world.run(1)
  let was = massCentre(ragdoll),
    speed = 0
  for (let f = 0; f < LANDS && was.y > SWAPPED_AT; f++) {
    world.run(1)
    const now = massCentre(ragdoll)
    speed = (was.y - now.y) / STEP
    was = now
  }
  assert.ok(
    ragdoll.fallen && told.includes('lostBalance'),
    `falling at ${n(speed)} m/s, its centre ${n(was.y)} m up (${told})`,
  )
  const thick = asset.parts.map((part) => ({ ...part, radius: part.radius * THICKER }))
  ragdoll.setAsset({ parts: thick })
  world.run(1)
  const after = (was.y - massCentre(ragdoll).y) / STEP
  assert.ok(
    Math.abs(after - speed - G * STEP) < KEPT,
    `its centre fell at ${n(speed)} m/s, then at ${n(after)} m/s over the step it was made again in`,
  )
  world.run(LANDS)
  const times = (event: string) => told.filter((one) => one === event).length
  assert.deepEqual([times('lostBalance'), times('fallen')], [1, 1], `told ${told}`)
})
