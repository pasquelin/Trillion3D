/**
 * A body gone limp at the end of its time on its knees after a shot (`ragdollReflexes.h` law 11,
 * `ragdollShot.cpp` kneel), as the limp tests read it: against its twin, the same body the page
 * took every muscle of (`strength` 0) as that time ran out. Nothing posing it, taking its muscles
 * moves nothing: the two go alike to the bit, and what poses one shows as a gap between them.
 */
import assert from 'node:assert/strict'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { DOWN, kneeling } from './ragdollBehaviourKneel.fixture.ts'
import { after, type StandingBody } from './ragdollBehaviourShot.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Seconds before its time on its knees is up that `spentOn`'s `before` runs: its pressing hand
 *  read, or what the page asks of it before. */
const PRESSED_BEFORE = 0.1
/** Seconds it is followed falling on, at most. */
const FALL_ON = 1.5
/** How far its forearms' tips may stand from its twin's, whose every muscle the page took as its
 *  time on its knees ran out, metres: none but the floats' rounding — gone limp, nothing poses
 *  it, so taking its muscles moves nothing: the same body under the same forces, stepped alike to
 *  the bit —; a hand its muscles still held would stay as its twin's slides off the wound. */
export const LET_GO = 0.001
/** Seconds a body and its twin are run on once asked to curl (`curledOn`). */
const CURLED = 1

/** The forearms' tips of `ragdoll` now, left then right. */
export const tipsOf = (ragdoll: Ragdoll) =>
  [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)].map((k) => tipOf(ragdoll, k))

/** Frame by frame, the forearms' tips of `body` falling on, until its pelvis is down (`DOWN` of
 *  `stood`, its standing height) or `FALL_ON` s. */
export function tipsFalling(body: StandingBody, stood: number) {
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
export function apart(a: Vector3[][], b: Vector3[][]) {
  const frames = Math.min(a.length, b.length)
  const gaps = a
    .slice(0, frames)
    .flatMap((tips, f) => tips.map((tip, s) => tip.distanceTo(b[f][s])))
  return { most: maxOf(gaps), frames }
}

/** The most a forearm's tip of `a` stands from the same one of its twin `b`'s now, metres. */
export const twinsApart = (a: StandingBody, b: StandingBody) =>
  apart([tipsOf(a.ragdoll)], [tipsOf(b.ragdoll)]).most

/** Asks `spent` and its twin `slack` to curl — anew, or again as a page asking at each frame
 *  does — and runs them on `CURLED` s: how far a forearm's tip of `spent` then stands from its
 *  twin's, metres. */
export function curledOn(spent: StandingBody, slack: StandingBody) {
  for (const body of [spent, slack]) {
    body.ragdoll.act('curl')
    after(body, Math.round(CURLED / STEP))
  }
  return twinsApart(spent, slack)
}

/** Shot to its knees as `kneeling(options)` drops it, `before(body)` run `PRESSED_BEFORE` s before
 *  its time there is up; as it runs out, every muscle of it taken by the page (`strength` 0) when
 *  `slack`, then `ending(body)` run: the body, and its forearms' tips falling on. */
export async function spentOn(
  slack: boolean,
  options: Parameters<typeof kneeling>[0] = {},
  before?: (body: StandingBody) => void,
  ending?: (body: StandingBody) => void,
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

/** The spent body and its twin with no muscle (`spentOn` not slack, then slack), asked alike. */
export async function spentTwins(
  ...asked: Parameters<typeof spentOn> extends [boolean, ...infer A] ? A : never
) {
  return [await spentOn(false, ...asked), await spentOn(true, ...asked)] as const
}

/** Asserts the forearms' tips of a spent body (`spent`) stood within `LET_GO` of its twin's with
 *  no muscle (`slack`), frame by frame. */
export function asTwins(spent: Vector3[][], slack: Vector3[][]) {
  const { most, frames } = apart(spent, slack)
  assert.ok(
    most <= LET_GO,
    `limp, a forearm's tip ${n(most, 4)} m from its twin's with no muscle (${frames} frames)`,
  )
}
