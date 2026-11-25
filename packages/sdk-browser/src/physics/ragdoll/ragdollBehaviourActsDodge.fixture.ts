/**
 * The test humanoid as the dodge tests take it (`ragdollActs.h` law 5): staged on the dodge's row
 * by the engine (`staged`) or as a test stages it, its tuning patched, standing still a while
 * before it is asked; the speeds they throw it at; and what they read of a throw — how far its
 * centre is carried by the act's end, the sole on its way's side, the first step a shove then asks
 * and whether it waited a reaction. Lengths in metres, a frame one fixed step; its front -z, its
 * right +x: the way it is thrown.
 */
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import {
  RAGDOLL_TUNING,
  type RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { centreOf, G, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre, shove, STEPS_ONCE } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The way it is thrown: its right. */
export const ASIDE = { x: 1, y: 0, z: 0 }
/** How long it stands before it is asked to dodge, s: still on its feet. */
const STILL = 0.5
/** The share of each number its law gives that it keeps: its push lasts whole steps, its holds
 *  damp a few hundredths of what they see moving over a step, a frame's mean speed straddles the
 *  push's last step, and the duck its dodge asks lowers its centre — its pendulum a little
 *  quicker, the point it comes to rest at a little nearer. */
export const KEPT = 0.8
/** A speed its soles bear, legs a second. This body stands on its calves' ends, 0.1 m to either
 *  side of its centre, under a centre 1.13 m up: its pendulum's rate ω = √(g / h) is 2.95 /s.
 *  Thrown at v over `dodge.push` (0.18 s), its capture point comes at most v·(push / 2 + 1 / ω) =
 *  0.43 s × v its way: at a fifth of a leg a second, 0.18 m/s, 0.077 m — 23 mm short of its
 *  calves' ends: no catch to answer, no step. */
export const BORNE = 0.2
/** A speed past what its soles bear but within their rounding, legs a second: at a third of a leg
 *  a second, 0.3 m/s, its capture point comes 0.129 m its way — 0.029 m past its calf's end, more
 *  than the 0.019 m its trunk brings back of it and `step.slack` let stand there; 0.021 m short of
 *  that end's 0.05 m rounding, and 0.04 m short of where a catch read against that rounding
 *  starts. Past its calf's end by that much from some 0.17 s on — its reaction to its own throw
 *  (`body.reaction`, 0.15 s) run since its dodge was asked —, it steps then, within its act's
 *  0.7 s. */
export const THROWN = 1 / 3

/** A body made in a world of its own and stood there: that world and that body. */
type Stage = () => Promise<{ world: World; ragdoll: Ragdoll }>

/** The humanoid staged on the dodge's row — or by `stage` —, its tuning patched by `tuning`, stood
 *  `STILL`: its world, itself, its centre of mass then, the height its soles stand at and their
 *  steps followed from there (`stepsOf`). */
export async function dodging(
  tuning?: RagdollTuningPatch,
  stage: Stage = () => staged(ragdollBehaviour('dodge')),
) {
  const { world, ragdoll } = await stage()
  if (tuning) ragdoll.tuning = tuning
  world.run(frames(STILL))
  const ground = solesHeight(ragdoll)
  return { world, ragdoll, from: massCentre(ragdoll), ground, steps: stepsOf(ragdoll, ground) }
}

/** Its pendulum's rate as it stands, ω = √(g / h), h its centre `from`'s height over its soles'
 *  `ground`. */
export const omegaOf = (from: XYZLike, ground: number) => Math.sqrt(G / (from.y - ground))

/** How far `speed` m/s carries its centre its way by the act's end, its pendulum's rate `omega`:
 *  brought to rest where its capture point stands — over its push at half that speed, then toward
 *  v / ω on as e^(−ω·t) shrinks. */
export function carried(speed: number, omega: number) {
  const [time, push] = [RAGDOLL_TUNING.dodge.time.default, RAGDOLL_TUNING.dodge.push.default]
  return (speed * push) / 2 + (speed / omega) * (1 - Math.exp(-omega * (time - push)))
}

/** The sole on its way's side of `soles` (`stepsOf`), and how far its way it stands from its
 *  centre `from`. */
export function nearSole(ragdoll: Ragdoll, soles: readonly number[], from: XYZLike) {
  const [a, b] = soles
  const near = centreOf(ragdoll, a).x > centreOf(ragdoll, b).x ? a : b
  return { near, stood: centreOf(ragdoll, near).x - from.x }
}

/** How long a shove's first step is waited for at most, s. */
const WAITED = 1

/** `ragdoll` shoved `toward` a way by `STEPS_ONCE` — its capture point some 0.2 m that way at
 *  once, past its soles — and `world` run a frame at a time till a step of its stumble begins,
 *  `WAITED` at most: the frames run before the one it began in (-1: none). */
export function shovedStep(
  world: World,
  ragdoll: Ragdoll,
  toward: readonly [number, number, number],
) {
  shove(ragdoll, toward, STEPS_ONCE)
  for (let f = 0; f < frames(WAITED); f++) {
    world.run(1)
    if (ragdoll.is('stumbling')) return f
  }
  return -1
}

/** How far a shove's first step may leave from a reaction after it, frames, either side: the frame
 *  and a half short of it a shove's first step is held to as the frames of its count add up
 *  (`ragdollBehaviourReaction.test.ts`), and as far past it — the shove read in its own frame or
 *  the next. A window counted from the shove (`shovedStep`); the step a dodge's own throw asks is
 *  held to its own, a frame either side, counted from the dodge's ask
 *  (`ragdollBehaviourActsDodgeReaction.test.ts` LATITUDE). */
const LEEWAY = 1.5

/** Whether the first step a shove asks, `stepped` frames after it (`shovedStep`), left a reaction
 *  after it (`body.reaction`), its capture point past its soles at once: no sooner and no later,
 *  within `LEEWAY`. */
export function reactedTo(stepped: number) {
  const reaction = RAGDOLL_TUNING.body.reaction.default
  return stepped >= 0 && Math.abs(stepped * STEP - reaction) <= LEEWAY * STEP
}
