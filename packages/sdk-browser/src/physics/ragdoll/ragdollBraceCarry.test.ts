// Braced arms carry (`ragdollReflexes.h` law 2, `ragdollBrace.cpp` carryOn). Realism: a person
// falling forward onto the hands is slowed by the arms from the step they touch, the elbows giving
// under the share of the body's weight they carry; the chest comes down later and slower than with
// no arm reaching, where it strikes what lies under it — the ground, or an arm caught beneath it a
// few centimetres up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { centreOf as partCentre, G, HUMANOID, lowestOf, STEP } from './ragdollBehaviour.fixture.ts'
import { n, tuned } from './ragdollBehaviourBody.fixture.ts'
import { personJoints } from './ragdollPerson.fixture.ts'
import { FELLS, massCentre, shove, standing } from './ragdollReflexes.fixture.ts'

/** How fast its limbs take a landing, m/s: as fast as the highest drop its legs land from lands,
 *  √(2·g·`fall.land`) — the speed law 2 has a hand carry all of its share at, its shoulder coming
 *  onto it that fast. Read on its chest — not its shoulders — it only marks the steps till its
 *  arms catch it. */
const LANDS = Math.sqrt(2 * G * tuned('fall.land') * HUMANOID.leg)

/**
 * The humanoid on a person's joints shoved down forward with its `brace`, its head's guard and its
 * windmill off, till its chest has struck: the frame its chest's lowest point first comes within
 * its own radius of the ground, and the fastest its centre comes down, m/s, from then on while
 * within it — whatever it strikes there: the ground, or an arm caught under it. That radius is
 * more than an arm is thick, so that a chest come down on its forearm has struck, and less than
 * the height its arms put out hold it at, so that a chest caught on them has not. With a brace, the
 * frame a hand first touched; the share of its weight its hands then carry — the body a plank
 * between them and its calves, its centre of mass between —; how far its chest dropped from there
 * to its strike, m; how fast it came down onto them, m/s, the step before; and the most it came
 * down faster than that over the steps it began faster than its limbs take a landing (`LANDS`).
 */
async function fallOnto(brace: number) {
  const { world, ragdoll, told } = await standing({
    asset: personJoints,
    reflexes: { brace, protectHead: 0, windmill: 0, getUp: 0, writhe: 0 },
    frames: 20,
  })
  shove(ragdoll, [0, 0, -1], FELLS)
  const ranks = (role: string) => ragdoll.parts.filter((p) => p.role === role).map((p) => p.index)
  const z = (ks: number[]) => ks.reduce((sum, k) => sum + partCentre(ragdoll, k).z, 0) / ks.length
  const [chest] = ranks('chest')
  const { radius } = ragdoll.asset.parts[chest]
  const fall = { struck: -1, speed: 0, touched: -1, share: 0, drop: 0, onto: 0, gained: -Infinity }
  let [y, was, from, catching] = [partCentre(ragdoll, chest).y, 0, 0, false]
  for (let f = 0; f < 150; f++) {
    world.run(1)
    const at = partCentre(ragdoll, chest).y
    const down = (y - at) / STEP
    if (fall.touched < 0 && told.includes('braced')) {
      const [feet, hands] = [z(ranks('calf')), z(ranks('lowerArm'))]
      const share = (feet - massCentre(ragdoll).z) / (feet - hands)
      Object.assign(fall, { touched: f, share: Math.min(1, Math.max(0, share)), onto: was })
      from = at
      catching = true
    }
    // From the step they touch, every step begun with its chest still coming down faster than its
    // limbs take a landing: up to the one they catch it in.
    catching = catching && was >= LANDS
    if (catching) fall.gained = Math.max(fall.gained, down - fall.onto)
    if (lowestOf(ragdoll, chest) <= radius) {
      if (fall.struck < 0) Object.assign(fall, { struck: f, drop: from - at })
      fall.speed = Math.max(fall.speed, down)
    }
    y = at
    was = down
  }
  return fall
}

test('falling forward onto its hands, its arms carry it from the step they touch — its chest no faster till they catch it — and it strikes later and slower than with no brace', async () => {
  const [braced, bare] = [await fallOnto(1), await fallOnto(0)]
  const hands = `a hand down at frame ${braced.touched}, its chest coming at ${n(braced.onto)} m/s, carrying ${n(braced.share)} of its weight, ${n(braced.gained)} m/s faster at most till caught`
  const told = `braced: ${hands}; its chest struck at frame ${braced.struck}, ${n(braced.drop)} m lower, at ${n(braced.speed)} m/s; no brace: at frame ${bare.struck} at ${n(bare.speed)} m/s`
  assert.ok(
    braced.touched >= 0 && braced.touched < braced.struck && bare.struck >= 0,
    `its hands down before its chest struck: ${told}`,
  )
  assert.ok(braced.onto >= LANDS, `it came onto them faster than ${n(LANDS)} m/s: ${told}`)
  // From the step its hands touch till they catch it, each hand down carries more of its share of
  // its weight than the fall's tone — all of it while its shoulder comes onto it faster than its
  // limbs take a landing (law 2) —, pushing its trunk up under its shoulders: its chest comes down
  // no faster than as they touched. Carrying nothing, they leave it falling on, faster at each
  // step. That holds that they carry from that step, not how much: a body whose weight's moment
  // its hands bore would still turn on at that rate, its chest coming down faster as it flattens;
  // here, at the fall's tone alone, it comes faster; at half what law 2 asks, only just no faster.
  assert.ok(braced.gained <= 0, `its arms carried from the step they touched: ${told}`)
  assert.ok(braced.struck > bare.struck, `its arms held its chest up longer: ${told}`)
  // Its arms carrying `share` of its weight as its chest drops `drop` take 2·share·g·drop off its
  // speed squared; at least half of that, as they touch nearly straight and their elbows' lever —
  // and the torque they carry with — grows from none as they bend.
  const taken = braced.share * G * braced.drop
  assert.ok(braced.speed ** 2 <= bare.speed ** 2 - taken, `its arms slowed its chest: ${told}`)
})
