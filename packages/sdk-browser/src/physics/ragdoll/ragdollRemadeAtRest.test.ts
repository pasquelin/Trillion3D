// A ragdoll made again where it lies at rest — its asset swapped (`setAsset`) — lies on as it lay:
// its new bodies asleep where the old ones lay, its fall's status kept, nothing told again; an
// 'active' one's wait for its get-up goes on from where it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { STEP, type World } from './ragdollBehaviour.fixture.ts'
import { heard, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'
import { madeIn } from './ragdollWords.fixture.ts'

const { asleep, faceDown, fallen, lost, rested } = RAGDOLL_STATUS
/** At rest, every part moves slower than this, m/s: the module's own bound (`REST_SPEED`). */
const REST_SPEED = 0.08
/** Frames it is watched for once made again: three seconds. */
const WATCHED = 180

/** The status the page last heard of `ragdoll`. */
const heardOf = (ragdoll: Ragdoll) => (ragdoll as RagdollHandle)._status

/** A humanoid in a world of the module gone limp with `reflexes`, lying where it fell until the
 *  page heard it asleep with `bits` up. */
async function lying(reflexes: Partial<RagdollReflexes>, bits: number) {
  const world = await ragdollWorld()
  const { ragdoll, asset } = world.place()
  ragdoll.reflexes = reflexes
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  const down = bits | asleep
  for (let f = 0; f < 900 && (heardOf(ragdoll) & down) !== down; f++) world.run(1)
  assert.equal(heardOf(ragdoll) & down, down, `it came to rest (${heardOf(ragdoll)}, ${told})`)
  return { world, ragdoll, asset, told }
}

/** Runs `world` `WATCHED` frames: each frame the page's status lacking a bit of `kept`, and the
 *  fastest any part moved between two frames, m/s. */
function watched(world: World, ragdoll: Ragdoll, kept: number) {
  const dropped: string[] = []
  let fastest = 0,
    was = ragdoll.parts.map((part) => part.position.clone())
  for (let f = 0; f < WATCHED; f++) {
    world.run(1)
    const now = ragdoll.parts.map((part) => part.position.clone())
    fastest = Math.max(fastest, maxOf(now.map((at, k) => at.distanceTo(was[k]) / STEP)))
    was = now
    if ((heardOf(ragdoll) & kept) !== kept) dropped.push(`frame ${f}: ${heardOf(ragdoll)}`)
  }
  return { dropped, fastest }
}

test("a limp body at rest, made again where it lies, lies on asleep: 'settled' told once, its status kept, no part moving", async () => {
  const { world, ragdoll, asset, told } = await lying({}, rested)
  const status = heardOf(ragdoll),
    before = told.length
  ragdoll.setAsset(asset)
  const { dropped, fastest } = watched(world, ragdoll, status)
  assert.deepEqual(dropped.slice(0, 5), [], `every bit it lay with (${status}) kept every frame`)
  assert.equal(heardOf(ragdoll), status, 'its status as it lay')
  assert.ok(ragdoll.is('settled') && ragdoll.fallen, 'settled and fallen')
  assert.deepEqual(told.slice(before), [], `nothing told again (${told})`)
  assert.equal(told.filter((event) => event === 'settled').length, 1, `told ${told}`)
  assert.ok(
    fastest < REST_SPEED,
    `a part moved at ${fastest.toFixed(3)} m/s, ${REST_SPEED} at rest`,
  )
})

test('a plain limp body lying asleep, made again where it lies, sleeps on: fallen and settled at every frame, no part moving', async () => {
  const { world, ragdoll, asset, told } = await lying(NO_REFLEXES, fallen)
  const status = heardOf(ragdoll),
    before = told.length
  ragdoll.setAsset(asset)
  const { dropped, fastest } = watched(world, ragdoll, status)
  assert.deepEqual(dropped.slice(0, 5), [], `every bit it lay with (${status}) kept every frame`)
  assert.deepEqual(told.slice(before), [], `nothing told again (${told})`)
  assert.ok(
    fastest < REST_SPEED,
    `a part moved at ${fastest.toFixed(3)} m/s, ${REST_SPEED} at rest`,
  )
})

test('a body with reflexes made again fallen and asleep where it lies, no rest told yet: at rest there, told so and on which side it lies', async () => {
  const { world, ragdoll, asset } = await lying({}, rested)
  const status = heardOf(ragdoll),
    side = rested | faceDown
  // Heard fallen and asleep alone — the step that would have told its rest never sent —.
  ;(ragdoll as RagdollHandle)._status = status & ~side
  ragdoll.setAsset(asset)
  world.run(2)
  assert.equal(
    heardOf(ragdoll) & side,
    status & side,
    `at rest, face down as it lay (${status} as it lay, ${heardOf(ragdoll)} made again)`,
  )
})

test("an 'active' body resting, made again where it lies, hands its new bodies its status and waits on for its get-up (no module)", () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  ragdoll.reflexes = { getUp: 0.5 }
  ragdoll.mode = 'active'
  const first = madeIn(page)
  assert.equal(first.status, 0, 'a first make hands none')
  const down = fallen | lost | rested
  page.tick(first.id, ragdoll, down)
  for (let f = 0; f < 10; f++) page.frame()
  const getUp = (ragdoll as RagdollHandle)._getUp,
    waited = getUp.rested
  assert.ok(waited > 0, 'resting, it waits to get up')
  ragdoll.setAsset(asset)
  const again = madeIn(page)
  assert.equal(again.status, down, 'made again where it lies: the status it had')
  page.tick(again.id, ragdoll, down)
  page.frame()
  assert.ok(
    getUp.rested > waited,
    `its wait goes on from ${waited.toFixed(3)} s (${getUp.rested.toFixed(3)} s)`,
  )
  // A rise by its muscles leaves it 'active': its get-up tells it rising.
  assert.ok(!getUp.rising, 'not risen yet')
})
