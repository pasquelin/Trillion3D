// Braced arms carry (`ragdollReflexes.h` law 2, `ragdollBrace.cpp` carryOn). Realism: a person
// falling forward onto the hands is slowed by the arms, the elbows giving under the share of the
// body's weight they carry; the chest comes down later and slower than with no arm reaching.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf as partCentre, lowestOf, STEP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { personJoints } from './ragdollPerson.fixture.ts'
import { centreOf, heard, shove } from './ragdollReflexes.fixture.ts'

/** The shove that throws the humanoid down forward, N·s (`ragdollBrace.test.ts`); a part touches
 *  the ground with its lowest point this low, m; gravity, m/s². */
const PUSH = 180
const TOUCH = 0.01
const G = 9.81

/**
 * The humanoid on a person's joints shoved down forward with its `brace`, its head's guard and its
 * windmill off: the frame its chest first touches the ground and its centre's vertical speed then;
 * with a brace, the frame a hand first touched, the share of its weight its hands then carry — the
 * body a plank between them and its calves, its centre of mass between — and how far its chest
 * dropped from there to its touch, m.
 */
async function fallOnto(brace: number) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.setAsset(personJoints(ragdoll.asset))
  ragdoll.reflexes = { brace, protectHead: 0, windmill: 0, getUp: 0, writhe: 0 }
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(20)
  shove(ragdoll, [0, 0, -1], PUSH)
  const ranks = (role: string) => ragdoll.parts.filter((p) => p.role === role).map((p) => p.index)
  const z = (ks: number[]) => ks.reduce((sum, k) => sum + partCentre(ragdoll, k).z, 0) / ks.length
  const [chest] = ranks('chest')
  const fall = { frame: -1, speed: NaN, touched: -1, share: 0, drop: 0 }
  let [before, from] = [partCentre(ragdoll, chest).y, 0]
  for (let f = 0; f < 150 && fall.frame < 0; f++) {
    world.run(1)
    const y = partCentre(ragdoll, chest).y
    if (fall.touched < 0 && told.includes('braced')) {
      const [feet, hands] = [z(ranks('calf')), z(ranks('lowerArm'))]
      const share = (feet - centreOf(ragdoll).z) / (feet - hands)
      Object.assign(fall, { touched: f, share: Math.min(1, Math.max(0, share)) })
      from = y
    }
    if (lowestOf(ragdoll, chest) <= TOUCH)
      Object.assign(fall, { frame: f, speed: (y - before) / STEP })
    before = y
  }
  fall.drop = fall.touched < 0 || fall.frame < 0 ? 0 : from - before
  return fall
}

test('falling forward onto its hands, its arms carry their share of its weight: its chest strikes later and slower than with no brace', async () => {
  const [braced, bare] = [await fallOnto(1), await fallOnto(0)]
  const hands = `a hand down at frame ${braced.touched}, carrying ${n(braced.share)} of its weight`
  const told = `braced: ${hands}, the chest down ${n(braced.drop)} m lower at frame ${braced.frame} at ${n(braced.speed)} m/s; no brace: at frame ${bare.frame} at ${n(bare.speed)} m/s`
  assert.ok(braced.touched >= 0 && braced.frame >= 0 && bare.frame >= 0, `both touched: ${told}`)
  assert.ok(braced.frame > bare.frame, `its arms held its chest up longer: ${told}`)
  // Its arms carrying `share` of its weight as its chest drops `drop` take 2·share·g·drop off its
  // speed squared; at least half of that, as they touch nearly straight and their elbows' lever —
  // and the torque they carry with — grows from none as they bend.
  const taken = braced.share * G * braced.drop
  assert.ok(braced.speed ** 2 <= bare.speed ** 2 - taken, `its arms slowed its chest: ${told}`)
})
