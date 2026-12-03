// A falling body's legs and what they carry (`ragdollBrace.cpp` legsInFall, trunkTurn, giving,
// landingOf, `ragdollReflexes.h` laws 2 and 3), measured as a person's on the test humanoid in two
// falls, its steps turned off in both (`step.most` 0): no step catches it, whatever its balance's
// law — the fall is what is read here. TOPPLED — shoved at a leg a second: its balance lost with
// its feet still under it —, it falls about its feet: its soles stay on the ground until something
// else of it lands, its pelvis comes down slower than a free fall, its knees fold as it sits down
// falling back, its trunk leans the way it falls. TACKLED — shoved at 2.3 legs a second —, its hip
// is thrown off its feet: none of those laws is asked of it there. Once its chest is down nothing
// of its legs stands up off the ground, and its shins come down behind its knees. Heights over the
// floor it falls on, lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { G, HUMANOID, STEP } from './ragdollBehaviour.fixture.ts'
import { DEG, deg, frames, n, tuned } from './ragdollBehaviourBody.fixture.ts'
import {
  FALLS,
  fallen,
  FELL,
  riseDeg,
  STANDS,
  TOUCH,
  WATCHED,
  WAYS,
  when,
} from './ragdollFallLegs.fixture.ts'

/** A sole stands on the ground within the fall's touch of where its stance stood it (`fall.touch`,
 *  2.9 cm on the test humanoid): it bears the body while it does (`ragdollBrace.cpp`
 *  soleStands). */
const FOOTED = tuned('fall.touch') * HUMANOID.leg

for (const toward of WAYS)
  test(`toppled ${toward} about its feet, its soles stay on the ground until something else of it lands`, async () => {
    const { seen } = await fallen('topple', toward)
    const landed = seen.findIndex((frame) => frame.landed)
    const before = seen.slice(0, Math.max(0, landed))
    const highest = maxOf(before.map((frame) => maxOf(frame.soles)))
    const up = before.findIndex((frame) => maxOf(frame.soles) > FOOTED)
    const told = `something else of it down at ${when(seen, landed)}; its soles ${n(highest, 3)} m up at the highest before, first past ${n(FOOTED, 3)} m at ${when(seen, up)}`
    assert.ok(landed > 0, `something of it landed (${told})`)
    assert.ok(highest <= FOOTED, `its soles stayed on the ground (${told})`)
  })

/** Its pelvis comes down on legs that carry at least the fall's tone `k` of its weight while its
 *  soles stand: at most (1 − k)·g down, a fall from its height h is no sooner than
 *  √(2h / ((1 − k)·g)) and strikes no faster than √(2·(1 − k)·g·h) — h its centre's drop from where
 *  it stood to where it lies as its seat touches. Its legs carrying all of it as fast as a drop of
 *  `fall.land` lands, its centre comes onto its ankles no faster, but for the step it is read in:
 *  g·dt more. A person's pelvis, falling back from standing, comes down in 0.6 to 0.9 s and strikes
 *  at 2 to 3 m/s; a free fall from its height, 4.2 m/s. Staged on the topple: the tackle throws
 *  its hip off its feet. */
test('toppled back about its feet, its pelvis comes down on its legs: no sooner, and no faster, than a fall its legs carry the fall’s tone of, its centre coming onto its feet no faster than a drop of `fall.land` lands', async () => {
  const { seen, stood, tone, lands } = await fallen('topple', 'back')
  const sat = seen.findIndex((frame) => frame.seat <= TOUCH)
  assert.ok(sat > 0, `its seat came down (never in ${WATCHED} s)`)
  const drop = stood - seen[sat].hip
  // Its pelvis's fastest way down up to the frame its seat touches; its centre's onto its ankles
  // while its soles alone bear it: nothing else of it down, no hand.
  const drops = seen.slice(1, sat + 1).map((frame, k) => (seen[k].hip - frame.hip) / STEP)
  const fastest = maxOf(drops)
  const borne = seen.findIndex((frame) => frame.landed || frame.hands <= TOUCH)
  const bore = borne < 0 ? sat : Math.min(sat, borne)
  const closing = maxOf(
    seen.slice(1, bore + 1).map((frame, k) => (seen[k].onto - frame.onto) / STEP),
  )
  const [free, freeSpeed] = [Math.sqrt((2 * drop) / G), Math.sqrt(2 * G * drop)]
  const [soonest, most] = [free / Math.sqrt(1 - tone), freeSpeed * Math.sqrt(1 - tone)]
  const told = `its pelvis down ${n(drop, 2)} m at ${when(seen, sat)}, ${n(fastest, 2)} m/s at its fastest; a free fall ${n(free, 2)} s and ${n(freeSpeed, 2)} m/s, its legs' at the soonest ${n(soonest, 2)} s, at most ${n(most, 2)} m/s; its centre onto its feet at ${n(closing, 2)} m/s at most, ${n(lands, 2)} m/s a landing`
  assert.ok(seen[sat].t >= soonest, `its pelvis came down no sooner than on its legs (${told})`)
  assert.ok(fastest <= most, `its pelvis came down no faster than on its legs (${told})`)
  assert.ok(closing <= lands + G * STEP, `its legs took it as a landing (${told})`)
})

/** Its knees' bend as its trunk comes down, the most over the last 0.1 s before it touches: past
 *  45°, its hip within 0.92 of its leg from its ankle — sat down on its legs, where a body toppling
 *  as a board keeps them straight, its hip a whole leg away; its stance's own knees some 23°. Read
 *  there, not from the shove; on the topple, the tackle's legs folding in the air off its feet. */
const BEFORE = 0.1
const FOLDED = 45 * DEG

test('toppled back about its feet, it sits down on its legs: its knees bent past 45° as its trunk touches the ground', async () => {
  const { seen } = await fallen('topple', 'back')
  const landed = seen.findIndex((frame) => frame.trunk <= TOUCH)
  const last = seen.slice(Math.max(0, landed - frames(BEFORE)), landed + 1)
  const bent = maxOf(last.map((frame) => frame.knees))
  const most = maxOf(seen.slice(0, Math.max(0, landed)).map((frame) => frame.knees))
  const told = `its trunk down at ${when(seen, landed)}, its knees bent ${deg(bent)} as it touched, ${deg(most)} at most before`
  assert.ok(landed > 0, `its trunk came down (${told})`)
  assert.ok(bent > FOLDED, `its knees folded as it came down (${told})`)
})

/** On its soles its hips turn its trunk the way it leans about them, giving that turn within
 *  `muscle.give` of where they hold it at their whole torque (`ragdollBrace.cpp` trunkTurn, bearAt):
 *  from the step its balance is lost until something else of it is down, its trunk never leans
 *  back against the way it falls past that — a person shoved falls in one piece, its trunk never
 *  left behind by the push. Read from the shove, it read the frames before its fall too, which are
 *  its balance's: how far a balance's hips bend its trunk is no fall's law. Holding their pose
 *  where it stood at each step, its hips let its trunk fall the way it first leant: shoved at its
 *  trunk at a leg a second, its hips led, and it came down toppled back on its seat leaning
 *  forward, toppled forward on its knees arched back. Staged on the topple: the tackle throws its
 *  hips off its feet. */
for (const toward of WAYS)
  test(`toppled ${toward}, its trunk falls with it: on its feet it never leans against its fall past \`muscle.give\``, async () => {
    const { seen, give, lost } = await fallen('topple', toward)
    const landed = seen.findIndex((frame) => frame.landed)
    const from = Math.max(lost, 0)
    const before = seen.slice(from, landed < 0 ? seen.length : landed)
    const least = minOf(before.map((frame) => frame.lean))
    const at = before.findIndex((frame) => frame.lean === least)
    const told = `its balance lost at ${when(seen, lost)}, something else of it down at ${when(seen, landed)}; its trunk ${deg(-least)} back against its fall at the most, at ${when(seen, at < 0 ? -1 : from + at)}, ${deg(give)} the most a bearing hip leaves it`
    assert.ok(lost >= 0 && landed > lost, `its balance went, then something of it landed (${told})`)
    assert.ok(least >= -give, `its trunk fell with it (${told})`)
  })

/** How long after its chest is down nothing of its legs stands up off the ground, s. */
const LIES = 1

for (const by of FALLS)
  for (const toward of WAYS)
    test(`${FELL[by]} ${toward}, a second after its chest is down nothing of its legs stands 30° up off the ground`, async () => {
      const { seen } = await fallen(by, toward)
      const chest = seen.findIndex((frame) => frame.chest <= TOUCH)
      const late = chest < 0 ? [] : seen.slice(chest + frames(LIES))
      const highest = maxOf(late.map((frame) => frame.legs))
      const told = `its chest down at ${when(seen, chest)}, a bone of its legs ${late.length ? riseDeg(highest) : 'unseen'} up at the highest a second on`
      assert.ok(late.length > 0, `its chest came down in time to be watched a second on (${told})`)
      assert.ok(highest <= STANDS, `its legs lie (${told})`)
    })

/** How long a slack shin `length` m long, let go `rise` (a sine) up behind its knee on the ground,
 *  stands past 30° up, s: a rod falling about its end, φ'' = 3g·sin φ / 2L, φ off upright, stepped
 *  at a thousandth of a frame; let go upright, it stands — `WATCHED` at most. On the test
 *  humanoid's 0.45 m shin, some 0.3 s let go 70° up, 0.4 s 79° up. */
function slackUp(rise: number, length: number) {
  const [pull, dt] = [(3 * G) / (2 * length), STEP / 1000]
  let [off, spin, t] = [Math.acos(Math.min(1, rise)), 0, 0]
  while (Math.cos(off) > STANDS && t < WATCHED) {
    spin += pull * Math.sin(off) * dt
    off += spin * dt
    t += dt
  }
  return t
}

/** A shin stood up off the ground while its knee is on it — a knee striking first, its shin swinging
 *  down after it — is held up by no muscle (`holdsAtMost`), and one its knee draws down toward the
 *  pose it stood in is let down at its tone: it stands past 30° up no longer than the same shin let
 *  go slack from the highest it stood with its knee down. Bound by a slack shin let go 70° up, it
 *  read a shin that stood higher as held: the test humanoid tackled forward stood a shin 79° up with
 *  its knee down, past 30° for 0.37 s — over the 0.3 s of one let go 70° up, under the 0.4 s of one
 *  let go 79° up and drawn down by nothing. The tackle's knees strike first, its legs folded in the
 *  air. */
test('tackled forward, its shins come down behind its knees: none stands 30° up off the ground while its knee is on it longer than a slack shin let go as high', async () => {
  const { seen, shin } = await fallen('tackle', 'front')
  const knees = seen.findIndex((frame) => frame.shins.some((each) => each.kneeDown))
  // Each shin's time past 30° up with its knee down — read on frames, n of them span n − 1 steps:
  // a slack shin let go on a frame 35.6° up is past 30° on six, over its 0.085 s —, the highest it
  // stood so, and a slack one's.
  const legs = [0, 1].map((s) => {
    const down = seen.filter((frame) => frame.shins[s].kneeDown).map((frame) => frame.shins[s].rise)
    const highest = down.length ? maxOf(down) : -1
    const up = Math.max(0, down.filter((rise) => rise > STANDS).length - 1) * STEP
    return { up, highest, slack: slackUp(highest, shin) }
  })
  const each = legs.map(
    (leg) =>
      `${n(leg.up, 2)} s up past 30°, ${riseDeg(leg.highest)} at the highest, ${n(leg.slack, 2)} s slack`,
  )
  const told = `a knee down at ${when(seen, knees)}; its shins with their knees down: ${each.join(' and ')}`
  assert.ok(knees >= 0, `it came down on its knees (${told})`)
  assert.ok(
    legs.every((leg) => leg.up <= leg.slack),
    `its shins came down behind its knees (${told})`,
  )
})
