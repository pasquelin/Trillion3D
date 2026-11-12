// The windmill while teetering (`ragdollReflexes.h` laws 7 and 9, `ragdollBalance.cpp` stand,
// `ragdollWindmill.cpp` turnCircle): held back at an edge, the arms come to their circling over
// `CIRCLE_RISE` from where the stance holds them, the circle begun at the angle they stand at.
// Realism: a person caught at a ledge swings the arms up and round from where they hung — the
// hands never snap to the top of a circle.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  FRONT,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
  tune,
} from './ragdollBehaviour.fixture.ts'
import {
  AHEAD,
  armsForward,
  at,
  circleAngle,
  DOWN,
  jointOf,
  n,
  rankOf,
  reader,
  wrap,
} from './ragdollBehaviourBody.fixture.ts'
import { edgeBody, edgeWindow } from './ragdollEdgeWindow.fixture.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'
import { shove } from './ragdollReflexes.fixture.ts'

/** The platform's top and its edge ahead of the soles, as `ragdollBehaviourTeeter.test.ts` has
 *  them; a shove past what a body of its build holds there, N·s (`edgeWindow`): it teeters some
 *  0.4 s on two quick steps drawn back to the edge, then goes over. */
const TOP = 2
const EDGE = -0.25
const HARD = 60
/** Seconds the circling takes to come (`ragdollBalance.cpp` CIRCLE_RISE). */
const CIRCLE_RISE = 0.2
/** The fastest a person's forearm swings, m/s: a thrower's hand, some 10 m/s at release. */
const ARM_FASTEST = 10
/** The most a forearm tip's velocity changes in a frame, m/s: a hold following an aim that moves
 *  smoothly gives under 2; an aim that jumped half a metre, some 14 (`ragdollDrive.cpp` holdBody,
 *  its target's own motion followed). */
const ARM_JERK = 4
/** How far, radians, a hand strays about the shoulders from the angle the stance held it at while
 *  its circle comes and stays, the circle's rate tuned to 0: its own pull and the body's sway. */
const START_STRAY = 0.5
/** Seconds watched from the teeter's start. */
const WATCHED = 0.6

/** The middle of the shoves `ragdoll` holds teetering at the edge, N·s (`edgeWindow`). */
function held(ragdoll: Ragdoll) {
  const { middle } = edgeWindow(edgeBody(ragdoll), -EDGE)
  assert.ok(middle !== undefined, 'a shove it holds at the edge')
  return middle
}

/**
 * The humanoid on a platform `TOP` high, its edge `EDGE` ahead, reflexes `reflexes` over the
 * defaults, tuned by `tuning`, its arms animated by `animate` (none: the still T pose), settled
 * 1 s, then shoved toward the drop by what `push` gives for it: frame by frame from the shove, its
 * forearms' tips, each hand's angle about its shoulder from the trunk — read against the body as
 * it stands at that frame —, and whether it teeters; the frame its teeter began (from the shove).
 */
async function atLedge(
  reflexes: Partial<RagdollReflexes>,
  tuning: RagdollTuningPatch,
  push: (ragdoll: Ragdoll) => number,
  animate?: (model: Parameters<typeof armsForward>[0]) => () => void,
) {
  const world = await ragdollWorld()
  block(world, [4, TOP, 4], [0, TOP / 2, EDGE + 2])
  const { ragdoll, model, id } = made(world, [0, TOP, 0], { asset: personJoints })
  tune(world, id, tuning)
  ragdoll.reflexes = { getUp: 0, ...reflexes }
  ragdoll.mode = 'active'
  const arms = animate?.(model)
  const run = reader(world, id)
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const uppers = [rankOf(ragdoll, 'upperArm', -1), rankOf(ragdoll, 'upperArm', 1)]
  const read = () => {
    const tips = lowers.map((k) => tipOf(ragdoll, k))
    const angles = uppers.map((k, s) => circleAngle(ragdoll, jointOf(ragdoll, k), tips[s]))
    return { tips, angles, teetering: run.has(S.teetering) }
  }
  const settle: ReturnType<typeof read>[] = []
  run.run(60, () => settle.push(read()), arms)
  const start = run.frame
  shove(ragdoll, FRONT, push(ragdoll))
  const frames: ReturnType<typeof read>[] = []
  run.run(150, () => frames.push(read()), arms)
  const rose = run.rose.get(S.teetering)
  return { frames, settle, began: rose === undefined ? undefined : rose - start - 1 }
}

/** The velocity of a point a frame apart, m/s. */
const velocity = (now: Vector3, before: Vector3) => minus(now, before).multiplyScalar(1 / STEP)

test('teetering, its arms come to their circle over 0.2 s: no forearm faster than a person swings one, none jerked', async () => {
  const { frames, began } = await atLedge({}, {}, held)
  assert.ok(began !== undefined, 'it teetered at the edge')
  const end = Math.min(frames.length - 1, began + Math.ceil((CIRCLE_RISE + 0.1) / STEP))
  let fastest = 0,
    jerk = 0
  for (let f = Math.max(began, 2); f <= end; f++)
    for (const s of [0, 1]) {
      const now = velocity(frames[f].tips[s], frames[f - 1].tips[s])
      const before = velocity(frames[f - 1].tips[s], frames[f - 2].tips[s])
      fastest = Math.max(fastest, now.length())
      jerk = Math.max(jerk, minus(now, before).length())
    }
  const told = `from ${at(began)} to ${at(end)}: ${n(fastest)} m/s at most, changed by ${n(jerk)} m/s in a frame`
  assert.ok(fastest <= ARM_FASTEST, `no forearm tip past ${ARM_FASTEST} m/s ${told}`)
  assert.ok(
    jerk <= ARM_JERK,
    `no forearm tip's velocity changed by more than ${ARM_JERK} m/s in a frame ${told}`,
  )
})

test('teetering, the circle begins at the angle its arms stand at: held forward, its rate 0, the hands stay forward', async () => {
  // Its stagger off, the shove leaves its arms where the stance holds them; the circle's rate and
  // the second arm's phase 0, the circle stays where it began — and takes no momentum: shoved past
  // what it holds, it teeters a while before it goes over.
  const { frames, settle, began } = await atLedge(
    { stagger: 0 },
    { windmill: { slow: 0, fast: 0, phase: 0 } },
    () => HARD,
    (model) => armsForward(model, DOWN, AHEAD),
  )
  assert.ok(began !== undefined, 'it teetered at the edge')
  const stood = [0, 1].map((s) => {
    const angles = settle.slice(-10).map((frame) => frame.angles[s])
    return angles.reduce((sum, angle) => sum + angle, 0) / angles.length
  })
  const watched = frames
    .slice(began, began + Math.round(WATCHED / STEP))
    .filter((frame) => frame.teetering)
  assert.ok(
    watched.length * STEP >= CIRCLE_RISE + 0.1,
    `it teetered ${n(watched.length * STEP)} s: long enough for its circle to come`,
  )
  let stray = 0
  for (const frame of watched)
    for (const s of [0, 1]) {
      const angle = frame.angles[s]
      if (!Number.isNaN(angle)) stray = Math.max(stray, Math.abs(wrap(angle - stood[s])))
    }
  assert.ok(
    stray <= START_STRAY,
    `its hands ${n(stray)} rad at most from where they stood (${stood.map((a) => n(a)).join(', ')} rad from the trunk) as the circle came`,
  )
})
