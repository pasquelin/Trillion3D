// The reaction before the catch step (`ragdollReflexes.h` law 1, `ragdollBalance.cpp` balance):
// its capture point past its feet and hips, a standing body takes its first step a reaction later
// (`body.reaction`), and each next step of the row as the last lands. Realism: a person shoved
// takes some 0.15 s before the first foot moves; once stumbling, one step follows the other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { FRONT, HUMANOID, STEP } from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { at, n, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { solesHeight, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { shove, STEPS_ONCE } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** A shove whose first step, a reaction late, lands short of its capture point: a row of steps
 *  (`STEPS_ONCE`, the one that steps it once, puts its capture point some 0.2 m ahead, past its
 *  calves' ends and hips, 0.09 m) — in its legs a second, its whole mass at that speed: 1.462 of
 *  them, 90 N·s on the test humanoid's 0.9 m leg and 68.4 kg, past what one step as long as its leg
 *  stands on catches (`ragdollStumbleSteps.test.ts`: at a leg a second one step catches it, and the
 *  next is the one that closes its stance). */
const ROW = 1.462
/** A reaction short of the default, seconds. */
const QUICK = 0.02
/** Frames run after the shove, at most. */
const AFTER = 90

/**
 * The humanoid standing, balance on, its `body.reaction` tuned to `reaction`, shoved forward by
 * what `push` gives for it as it stands, N·s, run `AFTER` frames — only till its first step begins
 * unless its `row` of steps is read: the frame its first step began (STUMBLING) and the frame its
 * balance went, counted from the shove, and its soles' steps.
 */
async function shoved(reaction: number, push: (ragdoll: Ragdoll) => number, row = false) {
  const tuning = { body: { reaction } }
  const { ragdoll, run } = await standingBody({ tuning, settle: SETTLE })
  const feet = stepsOf(ragdoll, solesHeight(ragdoll))
  shove(ragdoll, FRONT, push(ragdoll))
  if (row) run.run(AFTER, (frame) => feet.read(frame - SETTLE))
  else run.until(() => run.has(S.stumbling), AFTER * STEP)
  const since = (bit: number) => {
    const frame = run.rose.get(bit)
    return frame === undefined ? undefined : frame - SETTLE
  }
  return { stepped: since(S.stumbling), lost: since(S.lost), steps: feet.steps }
}

test('shoved, its first step comes a reaction after its capture point leaves its feet; with 0.02 s, sooner by the difference', async () => {
  const reaction = tuned('body.reaction')
  // With no reaction the step begins in the very frame its capture point first stands past its
  // feet and hips: the frame the others' wait begins at. Until a step begins the three runs are
  // the same, bit for bit: the reaction is read by nothing else here.
  const [none, quick, own] = [
    await shoved(0, () => STEPS_ONCE),
    await shoved(QUICK, () => STEPS_ONCE),
    await shoved(reaction, () => STEPS_ONCE),
  ]
  const told = `stepped at ${at(none.stepped)} (no reaction), ${at(quick.stepped)} (${QUICK} s), ${at(own.stepped)} (${reaction} s)`
  assert.ok(
    none.stepped !== undefined && quick.stepped !== undefined && own.stepped !== undefined,
    `each run steps: ${told}`,
  )
  // The step begins in the frame its wait passes the reaction: a reaction of r waits ⌊r / step⌋
  // frames, as the steps add up.
  const waited = seconds(own.stepped - none.stepped)
  assert.ok(
    waited >= reaction - 1.5 * STEP && waited <= reaction + 0.5 * STEP,
    `its first step ${n(waited)} s after its capture point left its feet, ${reaction} s asked: ${told}`,
  )
  const sooner = seconds(own.stepped - quick.stepped)
  assert.ok(
    Math.abs(sooner - (reaction - QUICK)) <= STEP,
    `with ${QUICK} s it stepped ${n(sooner)} s sooner, ${n(reaction - QUICK)} asked: ${told}`,
  )
})

test('in a row of steps, each comes as the last lands: no second reaction', async () => {
  const reaction = tuned('body.reaction')
  const push = (ragdoll: Ragdoll) => ROW * HUMANOID.leg * massOf(ragdoll)
  const { steps, lost } = await shoved(reaction, push, true)
  // The steps of the row: those begun while its balance held.
  const row = steps.filter((step) => lost === undefined || step.up < lost)
  const told = row.map((s) => `sole ${s.sole} up ${at(s.up)}, down ${at(s.down)}`).join('; ')
  assert.ok(row.length >= 2 && row[0].down !== undefined, `a row of two steps: ${told || 'none'}`)
  const gap = seconds(row[1].up - row[0].down!)
  assert.ok(
    gap < reaction,
    `its second step left the ground ${n(gap)} s after the first landed, under its ${reaction} s reaction: ${told}`,
  )
})
