// Gone limp at the end of its time on its knees (`ragdollReflexes.h` law 11, `ragdollShot.cpp`
// kneel): nothing poses it, read against a twin the page took every muscle from — its wound's hand
// lets go, the acts asked before pose it no more, it falls on as a limp body does, lies limp till
// asked an act anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, FRONT, pointOf, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { DOWN, kneeling } from './ragdollBehaviourKneel.fixture.ts'
import { after, ARMS_OFF, CHEST_FRONT } from './ragdollBehaviourShot.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

/** The wound's hand: on it within this, metres, as it kneels. */
const ON_WOUND = 0.08
/** How long the shot's arms are kept up, s: past its time on its knees, its hand would stay. */
const HELD_LONG = 10
/** Seconds before its time on its knees is up that its pressing hand is read. */
const PRESSED_BEFORE = 0.1
/** Seconds it is followed falling on, at most, and how far its forearms' tips may stand from a
 *  body made limp there with its arm reflexes off, metres. */
const FALL_ON = 1.5
const LIMP_SAME = 0.05
/** How far its forearms' tips may stand from its twin's, whose every muscle the page took as its
 *  time on its knees ran out, metres: none but the floats' rounding — gone limp, nothing poses
 *  it, so taking its muscles moves nothing: the same body under the same forces, stepped alike to
 *  the bit —; a hand its muscles still held would stay as its twin's slides off the wound. */
const LET_GO = 0.001

/** The forearms' tips of `ragdoll` now, left then right. */
const tipsOf = (ragdoll: Parameters<typeof after>[0]['ragdoll']) =>
  [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)].map((k) => tipOf(ragdoll, k))

/** Frame by frame, the forearms' tips of `body` falling on, until its pelvis is down (`DOWN` of
 *  `stood`, its standing height) or `FALL_ON` s. */
function tipsFalling(body: Parameters<typeof after>[0], stood: number) {
  const { ragdoll } = body
  const tips: Vector3[][] = []
  let down = false
  after(body, Math.round(FALL_ON / STEP), () => {
    if (down) return
    tips.push(tipsOf(ragdoll))
    down = ragdoll.parts[0].position.y / stood < DOWN
  })
  return tips
}

/** The most a forearm's tip of `a` stood from the same one of `b`, frame by frame over the frames
 *  both read, metres, and those frames. */
function apart(a: Vector3[][], b: Vector3[][]) {
  const frames = Math.min(a.length, b.length)
  const gaps = a
    .slice(0, frames)
    .flatMap((tips, f) => tips.map((tip, s) => tip.distanceTo(b[f][s])))
  return { most: maxOf(gaps), frames }
}

/** Shot to its knees as `kneeling(options)` drops it, `before(body)` run `PRESSED_BEFORE` s before
 *  its time there is up; as it runs out, every muscle of it taken by the page (`strength` 0) when
 *  `slack`, then `ending(body)` run: the body, and its forearms' tips falling on. */
async function spentOn(
  slack: boolean,
  options: Parameters<typeof kneeling>[0] = {},
  before?: (body: Parameters<typeof after>[0]) => void,
  ending?: (body: Parameters<typeof after>[0]) => void,
) {
  const { body, knelt, stood } = await kneeling(options)
  assert.ok(knelt !== undefined, 'it never knelt')
  after(body, Math.round((tuned('shot.kneelTime') - PRESSED_BEFORE) / STEP))
  before?.(body)
  after(body, Math.round(PRESSED_BEFORE / STEP))
  if (slack) body.ragdoll.strength = 0
  ending?.(body)
  return { body, tips: tipsFalling(body, stood) }
}

/** Shot to its knees, the hand it lays on the wound kept there `HELD_LONG` s, its time there run
 *  out — every muscle of it then taken by the page (`strength` 0) when `slack` —: its nearer
 *  hand's distance to the wound `PRESSED_BEFORE` s before, and its forearms' tips falling on. */
async function pressedOn(slack: boolean) {
  let pressed = Infinity
  const { tips } = await spentOn(
    slack,
    { reactions: { look: 1 }, arms: 'wound', tuning: { shot: { holdWound: HELD_LONG } } },
    ({ ragdoll }) => {
      const wound = pointOf(ragdoll, rankOf(ragdoll, 'chest'), CHEST_FRONT)
      pressed = minOf(tipsOf(ragdoll).map((tip) => tip.distanceTo(wound)))
    },
  )
  return { pressed, tips }
}

test("its time on its knees up, its wound's hand lets go with its muscles", async () => {
  const [spent, slack] = [await pressedOn(false), await pressedOn(true)]
  const { pressed } = spent
  assert.ok(pressed <= ON_WOUND, `kneeling, its nearer hand ${n(pressed)} m from the wound`)
  const { most, frames } = apart(spent.tips, slack.tips)
  assert.ok(
    most <= LET_GO,
    `limp, a forearm's tip ${n(most, 4)} m from its twin's with no muscle (${frames} frames)`,
  )
})

/** Asserts the forearms' tips of a spent body (`spent`) stood within `LET_GO` of its twin's with
 *  no muscle (`slack`), frame by frame. */
function asTwins(spent: Vector3[][], slack: Vector3[][]) {
  const { most, frames } = apart(spent, slack)
  assert.ok(
    most <= LET_GO,
    `limp, a forearm's tip ${n(most, 4)} m from its twin's with no muscle (${frames} frames)`,
  )
}

/** Seconds it is left lying past `FALL_ON` — its writhe's whole time at the defaults
 *  (`writhe.time` · `reflexes.writhe`, 1.5 s), then its rest —, and the seconds it is then given
 *  to curl, asked anew. */
const LAIN = 3
const CURLED = 1

test('its time on its knees up, it lies limp till the page asks it an act anew', async () => {
  const [spent, slack] = [(await spentOn(false)).body, (await spentOn(true)).body]
  // The most a forearm's tip of it stands from its twin's now, metres.
  const gap = () => apart([tipsOf(spent.ragdoll)], [tipsOf(slack.ragdoll)]).most
  for (const body of [spent, slack]) after(body, Math.round(LAIN / STEP))
  const lain = gap()
  assert.ok(
    lain <= LET_GO,
    `lain ${LAIN} s, a forearm's tip ${n(lain, 4)} m from its twin's with no muscle`,
  )
  for (const body of [spent, slack]) {
    body.ragdoll.act('curl')
    after(body, Math.round(CURLED / STEP))
  }
  const curled = gap()
  assert.ok(
    curled > LET_GO,
    `asked to curl, a forearm's tip ${n(curled, 4)} m from its twin's with no muscle`,
  )
})

/** What the page asks of it before its time on its knees is up: its hands on its chest, and a
 *  shiver. */
function clutchedShivering({ ragdoll }: Parameters<typeof after>[0]) {
  ragdoll.act('clutch')
  ragdoll.act('shiver')
}

test('its time on its knees up, the acts the page asked before pose it no more', async () => {
  const [spent, slack] = [
    await spentOn(false, {}, clutchedShivering),
    await spentOn(true, {}, clutchedShivering),
  ]
  asTwins(spent.tips, slack.tips)
})

/** How weightless the page makes it before its time on its knees is up: short of floating it
 *  (`weightless.floats`, half); weightless whole as it runs out, it floats. */
const LIGHTER = 0.25

test('its time on its knees up, made weightless whole, it floats slack', async () => {
  const lighter = ({ ragdoll }: Parameters<typeof after>[0]) =>
    ragdoll.act('weightless', { weight: LIGHTER })
  const floated = ({ ragdoll }: Parameters<typeof after>[0]) => ragdoll.act('weightless')
  const [spent, slack] = [
    await spentOn(false, {}, lighter, floated),
    await spentOn(true, {}, lighter, floated),
  ]
  asTwins(spent.tips, slack.tips)
})

test('every reflex off, its time on its knees up, it falls on limp all the same', async () => {
  const [spent, slack] = [
    await spentOn(false, { reflexes: NO_REFLEXES }),
    await spentOn(true, { reflexes: NO_REFLEXES }),
  ]
  asTwins(spent.tips, slack.tips)
})

/** How far ahead of its chest the point its right arm aims at stands, metres. */
const AIM_AHEAD = 2

/** Shot to its knees — its right arm aiming ahead from its landing when `aimed` — and its time
 *  there run out — made `'limp'` then with `ARMS_OFF`, its aim let go of, when `limp` —: whether
 *  it still knelt then, and frame by frame its forearms' tips until its pelvis is down (`DOWN`) or
 *  `FALL_ON` s. */
async function fallingOn(limp: boolean, aimed = false) {
  const { body, knelt, stood } = await kneeling()
  assert.ok(knelt !== undefined, 'it never knelt')
  const { ragdoll } = body
  const ahead = new Vector3(FRONT[0], FRONT[1], FRONT[2]).multiplyScalar(AIM_AHEAD)
  if (aimed) ragdoll.aim(centreOf(ragdoll, rankOf(ragdoll, 'chest')).add(ahead), 1)
  after(body, Math.round(tuned('shot.kneelTime') / STEP))
  const kneels = body.run.has(S.kneeling)
  if (limp) {
    ragdoll.reflexes = ARMS_OFF
    if (aimed) ragdoll.aim(null)
    ragdoll.fall()
  }
  return { kneels, tips: tipsFalling(body, stood) }
}

/** The spent body's (`fallingOn(false, aimed)`) and the limp one's (`fallingOn(true, aimed)`):
 *  whether the spent one still knelt as its time was up, the most a forearm's tip of it stood from
 *  the limp one's, frame by frame, metres, and the frames read. */
async function limpGap(aimed: boolean) {
  const [spent, limp] = [await fallingOn(false, aimed), await fallingOn(true, aimed)]
  return { kneels: spent.kneels, ...apart(spent.tips, limp.tips) }
}

test("its time on its knees up, it falls on limp — no brace, guard nor windmill, no tone —: its hands go as a limp body's", async () => {
  const { kneels, most, frames } = await limpGap(false)
  assert.ok(kneels, 'it left its knees before its time there was up')
  assert.ok(
    most <= LIMP_SAME,
    `falling on, a forearm's tip ${n(most)} m from the limp body's (${frames} frames read)`,
  )
})

test('its time on its knees up, an arm the page aims falls on limp too: its hands go as those of a body let go of its aim', async () => {
  const { kneels, most, frames } = await limpGap(true)
  assert.ok(kneels, 'it left its knees before its time there was up')
  assert.ok(
    most <= LIMP_SAME,
    `falling on, a forearm's tip ${n(most)} m from the limp body's (${frames} frames read)`,
  )
})
