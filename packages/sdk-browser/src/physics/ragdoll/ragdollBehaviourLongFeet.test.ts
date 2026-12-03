// Each row the catalogue shows by `STEP`, a shove on the trunk that promises a step on level ground
// that holds its soles, pushes the body by its own measure (`ragdollBehaviours.ts` STEP, a tip:
// `ragdollPerform.ts` tipOf): its capture point carried a set share of its leg past its soles'
// front, whatever the length of its feet. Realism: a person shoved as the row says takes a step,
// on short feet or long; a shove of a set speed carries a body standing on its calves' ends past
// them, and leaves one on long feet within its soles, held there by its ankles with no step. Asked
// to walk by its act, a person on long feet sets each foot down ahead of the other, its ankle over
// where the ground's force passes, and walks on.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { dot, FRONT, minus, tipOf } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { calvesOf, shod } from './ragdollBehaviourShot.fixture.ts'
import { motionOf, seen, solesHeight, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { FOOT } from './ragdollFeet.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far each long foot's toes stand ahead of its ankle, metres: well past a person's
 *  (`FOOT.toes`), so far that a shove that steps the body standing on its calves' ends leaves its
 *  capture point within these soles. */
const TOES = 0.3

/** `asset` on long feet: the humanoid on a person's feet (`shod`), each foot's toes `TOES` ahead of
 *  its ankle, its heel, rounding and mass a person's (`FOOT`), its capsule lying flat under its
 *  ankle along its front. */
function longFeet(asset: RagdollAsset): RagdollAsset {
  const { heel, radius } = FOOT
  const parts = shod(asset).parts.map((part) => {
    if (part.role !== 'foot') return part
    const [right, up] = part.center
    const center = [right, up, (heel - TOES) / 2]
    return { ...part, center, halfHeight: (heel + TOES) / 2 - radius }
  })
  return { parts }
}

/** The rows the catalogue shows by `STEP`. */
const STEP_ROWS: readonly Parameters<Ragdoll['perform']>[0][] = [
  'balance',
  'balanceSettings',
  'balanceReset',
  'tripLow',
]

for (const id of STEP_ROWS)
  test(`shown as the ${id} row says, a body on long feet stumbles, then stands`, async () => {
    // The row's push carries its capture point past its soles' front, as far as it carries any
    // body's: a step catches it, and it stands on its long feet again.
    const { ragdoll, told } = await seen(id, {}, undefined, { asset: longFeet })
    const said = told.join(', ') || 'nothing'
    assert.ok(told.includes('stumbled'), `it stepped (told ${said})`)
    assert.ok(!told.includes('lostBalance'), `its balance kept (told ${said})`)
    assert.ok(ragdoll.is('standing'), `it stands (told ${said})`)
  })

/** The body's front, the way its walk is asked along (`way('front')`). */
const AHEAD = { x: FRONT[0], y: FRONT[1], z: FRONT[2] }
/** The least pace a person walks at, m/s: a drunk's, never a creep (the three gaits,
 *  `ragdollBehaviourActsBalance.test.ts`). */
const LEAST_PACE = 0.25

test('asked to walk by its act, a body on long feet sets its first step down ahead of the ankle it stands on, walks on and never falls', async () => {
  // Its walk sets each ankle where the ground's force passes as its foot comes down, short of
  // where its capture point comes to by what keeps its pace (`walkBehind`): each foot a stride on
  // from the last, ahead of the ankle it stands on, its long sole ahead of it to hold the body
  // coming over it. Set a sole's reach farther back, the force at its toes, its whole sole stood
  // behind it.
  const id = 'staggerWalk'
  const row = ragdollBehaviour(id)
  const { world, ragdoll } = await staged(row, longFeet)
  const told = heard(ragdoll)
  const motion = motionOf(ragdoll)
  const steps = stepsOf(ragdoll, solesHeight(ragdoll))
  const calves = calvesOf(ragdoll)
  const ankle = (s: number) => tipOf(ragdoll, calves[s])
  const from = dot(motion.centre, AHEAD)
  let first: number | undefined
  ragdoll.show(id)
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    motion.read()
    steps.read(f)
    const down = steps.steps.find((step) => step.down === f)
    if (first !== undefined || !down) continue
    const s = steps.soles.indexOf(down.sole)
    first = dot(minus(ankle(s), ankle(1 - s)), AHEAD)
  }
  const said = told.join(', ') || 'nothing'
  assert.ok(first !== undefined, `it stepped (told ${said})`)
  assert.ok(first > 0, `its first step down ${n(first)} m ahead of the other ankle (told ${said})`)
  const pace = (dot(motion.centre, AHEAD) - from) / row.within
  assert.ok(pace > LEAST_PACE, `it walks on at ${n(pace)} m/s (told ${said})`)
  assert.ok(!told.includes('lostBalance'), `its balance kept (told ${said})`)
})
