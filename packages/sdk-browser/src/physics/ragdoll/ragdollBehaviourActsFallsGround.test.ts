// The acts on the ground (`ragdollActs.h` law 14, `ragdollRise.cpp`, `ragdollCrawl.cpp`), measured
// as a person's on the test humanoid: knocked down onto its face or its back, it gets up by its own
// muscles in 2 to 4 s once its fall has landed and stays up, on the ground, its knees never bent
// backward — on a person's feet (`withFeet`), its hands the row's own (`withPerson`), its head
// guarded as the row guards it: a leg with no foot has no sole to be stood up on from all fours
// (`ragdollBehaviourActsRise.test.ts`) —; weakened past what lifts it, it tries, lies back and
// comes to rest; the get-up with no clip asks it, and once up — or lain back — lets it go, asking
// again after a wait doubled for each try lain back in a row; wounded, it crawls a few tenths of a
// metre a second with its trunk low, a spared arm dragging. The catalogue's proof of `riseUnaided`
// shows its row on the row's own humanoid, which has no feet.
// Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import {
  RAGDOLL_ACT,
  RAGDOLL_ACT_FLAG,
  RAGDOLL_STATUS as S,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import {
  centreOf,
  cross,
  lowestOf,
  minus,
  STEP,
  tipOf,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { acrossOf, frames, n, rankOf, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { GROUND_PROOFS } from './ragdollBehaviourProofsFallsGround.fixture.ts'
import { flatGap, staged, type Hook } from './ragdollBehaviourStand.fixture.ts'
import { withFeet } from './ragdollFeet.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

prove(GROUND_PROOFS)

/** A person's whole rise from the ground, s: from its fall landed to on its feet. */
const RISE = [2, 4]
/** The most a knee may stand bent backward, as the sine of its turn the wrong way: none, but for
 *  what a joint's limit gives under a load. */
const BACKWARD = 0.1
/** A wounded crawl's fastest pace, m/s: a few tenths of a metre a second. */
const CRAWL_PACE = 0.6
/** Crawling, its chest's centre stays under this, m: its trunk on or near the ground. */
const LOW = 0.4

/** How far `ragdoll`'s knees stand bent backward now, the worse of the two: the sine of the turn
 *  from its thigh to its shin about its right, the way a knee does not bend. */
function backward(ragdoll: Ragdoll) {
  const right = acrossOf(ragdoll)
  return maxOf(
    ([-1, 1] as const).map((side) => {
      const [thigh, calf] = [rankOf(ragdoll, 'thigh', side), rankOf(ragdoll, 'calf', side)]
      const upper = minus(tipOf(ragdoll, thigh), centreOf(ragdoll, thigh)).normalize()
      const lower = minus(tipOf(ragdoll, calf), centreOf(ragdoll, calf)).normalize()
      return cross(upper, lower).dot(right)
    }),
  )
}

/** The row's humanoid, its hands and a person's joints (`withPerson`), on a person's feet. */
const footed = (asset: RagdollAsset) => withFeet(withPerson(asset))

/** Row `id` staged on the footed humanoid and shown — `stimulus` in place of its own when given —,
 *  run for its time: the frames it had fallen at and stood again at for good — the first of the
 *  frames it stands on through the end of its time, once fallen; -1: never, or down again at the
 *  end —, its knees' worst bend backward, and how far its lowest support stands at the end over
 *  the ground it stood on: the lower of its soles. */
async function shown(id: RagdollBehaviourId, stimulus?: RagdollStimulus) {
  const row = ragdollBehaviour(id)
  const { world, ragdoll } = await staged(row, footed)
  ragdoll.show(id, {}, stimulus)
  const soles = [rankOf(ragdoll, 'foot', -1), rankOf(ragdoll, 'foot', 1)]
  const lowest = (ks: readonly number[]) => minOf(ks.map((k) => lowestOf(ragdoll, k)))
  let [fell, rose, knees, floor] = [-1, -1, 0, 0]
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (f === 0) floor = lowest(ragdoll.parts.map((_, k) => k))
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    // Up for good: a frame down after it stood again is a fall it was not up from.
    if (fell < 0 || !ragdoll.is('standing')) rose = -1
    else if (rose < 0) rose = f
    knees = Math.max(knees, backward(ragdoll))
  }
  return { ragdoll, world, fell, rose, knees, aloft: lowest(soles) - floor }
}

for (const [side, toward] of [
  ['its face', 'front'],
  ['its back', 'back'],
] as const)
  test(`knocked down onto ${side}, it gets up by its own muscles in 2 to 4 s, its knees never bent backward`, async () => {
    const stimulus: RagdollStimulus = { kind: 'shove', toward, speed: 2.9 }
    const { ragdoll, fell, rose, knees, aloft } = await shown('riseUnaided', stimulus)
    const took = seconds(rose - fell)
    const told = `fallen at ${n(seconds(fell))} s, up ${n(took)} s after; its knees bent backward ${n(knees)} at worst`
    assert.ok(fell >= 0 && rose > fell, `it got up and was still up at the end (${told})`)
    // Up on what it stands on: never told standing while it hangs over the ground.
    const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
    const ground = `its lowest support ${n(aloft)} m over the ground, ${n(touch)} at most`
    assert.ok(aloft <= touch, `on the ground at the end (${ground}; ${told})`)
    assert.ok(
      took >= RISE[0] && took <= RISE[1] + 1,
      `in a person's time, its fall's landing counted (${told})`,
    )
    assert.ok(knees < BACKWARD, `its knees bent as knees do (${told})`)
  })

test('lying at rest with no health left, too weak to lift itself, it tries — out of its rest —, lies back after `rise.give` and comes to rest again', async () => {
  const { world, ragdoll } = await staged({ ...ragdollBehaviour('riseUnaided'), from: 'lying' })
  ragdoll.act('health', { value: 0 })
  ragdoll.act('rise')
  let [left, back, stood] = [-1, -1, false]
  for (let f = 0; f < frames(6); f++) {
    world.run(1)
    stood ||= ragdoll.is('standing')
    if (left < 0 && !ragdoll.is('settled')) left = f
    if (left >= 0 && back < 0 && ragdoll.is('settled')) back = f
  }
  const told = `out of its rest at ${n(seconds(left))} s, at rest again ${n(seconds(back - left))} s after`
  assert.ok(!stood, `it never stood (${told})`)
  assert.ok(left >= 0, `it tried: its rise stirred it (${told})`)
  assert.ok(back > left && seconds(back - left) >= tuned('rise.give'), `it lay back (${told})`)
})

test('a rise held at no weight past `rise.give`, then weighed: it tries from there — its stage’s clock waited while it could not move', async () => {
  const { world, ragdoll } = await staged({ ...ragdollBehaviour('riseUnaided'), from: 'lying' })
  // Its get-up waits longer than the rise is held at none: nothing lets the rise go meanwhile.
  ragdoll.tuning = { getUp: { wait: 5 } }
  ragdoll.act('rise', { weight: 0 })
  world.run(frames(2))
  ragdoll.act('rise')
  const chest = rankOf(ragdoll, 'chest')
  const from = centreOf(ragdoll, chest)
  let moved = 0
  for (let f = 0; f < frames(1.5); f++) {
    world.run(1)
    moved = Math.max(moved, centreOf(ragdoll, chest).distanceTo(from))
  }
  assert.ok(moved >= 0.1, `weighed, its chest moved ${n(moved)} m`)
})

test('wounded on the ground, it crawls slowly along its way, its trunk low; an arm it spares drags', async () => {
  const run = async (first?: Hook) => {
    const row = ragdollBehaviour('crawl')
    const { world, ragdoll } = await staged(row)
    first?.(ragdoll)
    ragdoll.show('crawl')
    // Each hand's tip about its pelvis: how far it sweeps, reaching and pulling.
    const handOf = (s: -1 | 1) =>
      minus(tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', s)), centreOf(ragdoll, 0))
    const [from, hands, was] = [centreOf(ragdoll, 0), [0, 0], [handOf(-1), handOf(1)]]
    let high = 0
    for (let f = 0; f < frames(row.within); f++) {
      world.run(1)
      high = Math.max(high, centreOf(ragdoll, rankOf(ragdoll, 'chest')).y)
      ;([-1, 1] as const).forEach((s, at) => {
        const now = handOf(s)
        hands[at] += now.distanceTo(was[at])
        was[at] = now
      })
    }
    return { went: flatGap(from, centreOf(ragdoll, 0)), high, hands }
  }
  const [whole, spared] = [await run(), await run((r) => r.act('injuredArm', { side: 1 }))]
  const pace = whole.went / ragdollBehaviour('crawl').within
  const told = `went ${n(whole.went)} m, ${n(pace)} m/s, its chest ${n(whole.high)} m up at most; its spared right hand swept ${n(spared.hands[1])} m about its pelvis, its left ${n(spared.hands[0])}`
  assert.ok(whole.went > 0.5 && pace < CRAWL_PACE, `it crawled, slowly (${told})`)
  assert.ok(whole.high < LOW, `its trunk low (${told})`)
  assert.ok(spared.hands[1] < 0.5 * spared.hands[0], `its spared arm dragged (${told})`)
})

/** An active ragdoll made on the page, its get-up at 1 and no clip, told at rest after a fall: it
 *  rises at the next frame, which it is handed to. `tick` tells it `status`, its bodies `by` off
 *  where the animation stands. */
function lyingUnaided() {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.mode = 'active'
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  const tick = (status: number, by?: readonly number[]) => page.tick(id, ragdoll, status, by)
  tick(S.fallen | S.rested)
  return { page, ragdoll, model, told, tick }
}

/** The rise acts `page` wrote since: whether each was asked (on) or let go of. */
const rises = (page: ReturnType<typeof ragdollPage>) =>
  ofOp(taken(page.writer), OP.ragdollAct)
    .filter(({ words }) => words[2] === RAGDOLL_ACT.rise)
    .map(({ words }) => (words[3] & RAGDOLL_ACT_FLAG.on) !== 0)

test('with no clip, its get-up asks it to rise by its own muscles; once it stands, lets it go, sets its model where it stands and tells it (no module)', () => {
  const { page, ragdoll, model, told, tick } = lyingUnaided()
  page.frame()
  assert.deepEqual(rises(page), [true], 'asked to rise')
  assert.equal(ragdoll.mode, 'active', 'no blend: its muscles raise it')
  tick(S.fallen)
  page.frame()
  assert.deepEqual(rises(page), [], 'rising: nothing more asked')
  assert.equal(model.position.z, 0, 'its model left where it was while it rises')
  // Up 2 m along z from where its animation stands.
  tick(0, [0, 0, 2])
  page.frame()
  assert.deepEqual(rises(page), [false], 'up: let go of')
  assert.equal(told.at(-1), 'gotUp')
  assert.ok(Math.abs(model.position.z - 2) < 1e-6, `its model set there (${model.position.z})`)
})

test('with no clip, lain back too weak, its get-up lets its rise go, tells nothing, and asks again after `getUp.wait`, doubled for each try lain back in a row; stirred meanwhile, at once (no module)', () => {
  const { page, ragdoll, told, tick } = lyingUnaided()
  ragdoll.tuning = { getUp: { wait: 0.2 } }
  page.frame()
  assert.deepEqual(rises(page), [true], 'asked at once at a get-up of 1')
  /** Its rise stirs it, and it lies back at rest: let go of; the seconds till it is asked again. */
  const lainBack = () => {
    tick(S.fallen)
    page.frame()
    tick(S.fallen | S.rested)
    page.frame()
    assert.deepEqual(rises(page), [false], 'lain back: let go of')
    let f = 0
    for (; f < frames(2) && !rises(page).includes(true); f++) page.frame()
    return seconds(f)
  }
  const [first, second] = [lainBack(), lainBack()]
  const waited = `asked again ${n(first)} s, then ${n(second)} s after lying back`
  assert.ok(!told.includes('gotUp'), `no get-up told (${told})`)
  assert.ok(Math.abs(first - 0.2) <= 2 * STEP, `the whole wait after one try: ${waited}`)
  assert.ok(Math.abs(second - 0.4) <= 2 * STEP, `twice as long after two: ${waited}`)
  // Lain back once more, then stirred out of its rest: back at rest, it is asked at once.
  tick(S.fallen)
  page.frame()
  tick(S.fallen | S.rested)
  page.frame()
  rises(page)
  tick(S.fallen)
  page.frame()
  tick(S.fallen | S.rested)
  page.frame()
  assert.deepEqual(rises(page), [true], 'stirred, it tries again from its plain wait')
})

test('a rise its page asks of a body on its feet lasts until it has been down and is up again: no get-up told, its model left where it is, till then (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  const told = heard(ragdoll)
  ragdoll.mode = 'active'
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  ragdoll.act('rise')
  // On its feet, its bodies a metre along z from its animation: a model set there would move.
  page.tick(id, ragdoll, 0, [0, 0, 1])
  page.frame()
  assert.deepEqual(rises(page), [true], 'on its feet: asked, and held')
  assert.ok(!told.includes('gotUp'), `no get-up told for a body that never fell (${told})`)
  assert.equal(model.position.z, 0, 'its model left where it was')
  page.tick(id, ragdoll, S.fallen)
  page.frame()
  assert.deepEqual(rises(page), [], 'down: rising')
  page.tick(id, ragdoll, 0)
  page.frame()
  assert.deepEqual(rises(page), [false], 'up again: let go of')
  assert.equal(told.at(-1), 'gotUp')
})
