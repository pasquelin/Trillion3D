// A falling body's hands, its trunk and its body once down (`ragdollBrace.cpp` handsShare,
// `ragdollReflexes.h` law 4), measured as a person's on the test humanoid in two falls (toppled,
// tackled), its steps turned off (`step.most` 0). Both falls ask what holds however it fell:
// its hands down by the time its chest is; falling back, from its seat it goes on onto its back,
// never sat up there; falling forward, on its knees it goes on onto its hands, never kneeling back
// up. Heights over the floor it falls on, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { DEG, deg, n, seconds } from './ragdollBehaviourBody.fixture.ts'
import { FALLS, fallen, FELL, TOUCH, WAYS, when } from './ragdollFallLegs.fixture.ts'

/** Its hands brace what they guard: its chest, its face and its back — not its seat nor its pelvis,
 *  which a body sitting down falling back lands on with its shoulders as high over the floor as its
 *  arms are long, or one on its knees falling forward lowers with its chest still up. */
for (const by of FALLS)
  for (const toward of WAYS)
    test(`${FELL[by]} ${toward}, its hands are down by the time its chest is`, async () => {
      const { seen } = await fallen(by, toward)
      const hands = seen.findIndex((frame) => frame.hands <= TOUCH)
      const chest = seen.findIndex((frame) => frame.chest <= TOUCH)
      const told = `a hand down at ${when(seen, hands)}, its chest at ${when(seen, chest)}`
      assert.ok(chest >= 0, `its chest came down (${told})`)
      assert.ok(hands >= 0 && hands <= chest, `its hands were down first (${told})`)
    })

/** Sat up on its seat: its trunk within 30° of upright; lain back: within 30° of level. How long it
 *  may stay sat up once its seat is down, s — a frame or two passing through upright —, and by when
 *  after its seat touches it has lain back, s. */
const UPRIGHT = 30 * DEG
const SAT = 0.1
const LAIN = 0.6

for (const by of FALLS)
  test(`${FELL[by]} back onto its seat, it goes on onto its back: never sat up there past 0.1 s, its trunk within 30° of level 0.6 s after its seat touches`, async () => {
    const { seen } = await fallen(by, 'back')
    const sat = seen.findIndex((frame) => frame.seat <= TOUCH)
    const after = sat < 0 ? [] : seen.slice(sat)
    // The longest its trunk stood within 30° of upright at a stretch once its seat was down.
    let [longest, stretch] = [0, 0]
    for (const frame of after) {
      stretch = frame.tilt < UPRIGHT ? stretch + STEP : 0
      longest = Math.max(longest, stretch)
    }
    const lain = after.findIndex((frame) => frame.tilt > Math.PI / 2 - UPRIGHT)
    const then = sat < 0 ? 'none' : deg(seen[sat].tilt)
    const back = lain < 0 ? 'never' : `${n(seconds(lain), 2)} s after`
    const told = `its seat down at ${when(seen, sat)}, its trunk then ${then} from upright; sat up ${n(longest, 2)} s at most once down, lain back ${back}`
    assert.ok(sat >= 0, `its seat came down (${told})`)
    assert.ok(longest <= SAT, `it never sat up on its seat (${told})`)
    assert.ok(lain >= 0 && seconds(lain) <= LAIN, `it went on onto its back (${told})`)
  })

/** Down on its knees falling forward, its weight ahead of them, its trunk goes on down toward
 *  level: from its knee's landing to its chest's, it never comes back up toward upright by more than
 *  30° from the most it had tipped — a bounce, never a body kneeling back up. Its tilt read as its
 *  lean the way it falls (`Frame.lean`): read unsigned, from upright, a trunk come down on its knees
 *  leaning back against its fall and going on over upright to its front read as one rising from
 *  the most it had tipped — the test humanoid toppled forward at a leg a second, its centre 0.17 m
 *  behind its pelvis as its knee landed at 0.43 s, read 38.9° risen as its trunk passed upright at
 *  0.6 s on its way down. A trunk leaning against its fall is the next test's. */
const ROSE = 30 * DEG

for (const by of FALLS)
  test(`${FELL[by]} forward onto its knees, it goes on forward onto its hands: its trunk never comes back 30° toward upright before its chest is down`, async () => {
    const { seen } = await fallen(by, 'front')
    const knee = seen.findIndex((frame) => frame.shins.some((shin) => shin.kneeDown))
    const chest = seen.findIndex((frame) => frame.chest <= TOUCH)
    const told = (rose: number) =>
      `a knee down at ${when(seen, knee)}, its chest at ${when(seen, chest)}; its trunk back up ${deg(rose)} toward upright at the most between`
    assert.ok(chest >= 0, `its chest came down (${told(0)})`)
    assert.ok(knee >= 0 && knee <= chest, `a knee came down by the time its chest did (${told(0)})`)
    let [tipped, rose] = [-Math.PI, 0]
    for (const frame of seen.slice(knee, chest + 1)) {
      tipped = Math.max(tipped, frame.lean)
      rose = Math.max(rose, tipped - frame.lean)
    }
    assert.ok(rose <= ROSE, `it went on forward over its knees (${told(rose)})`)
  })
