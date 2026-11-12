/**
 * The shoves a balancing body holds at a drop's edge (`ragdollReflexes.h` laws 1, 7 and 9), worked
 * out from its build and its tuning (`edgeBody`), never read from a run: the linear inverted
 * pendulum along the shove as the module runs it — its centre c pushed by ω²·(c − p), p the line
 * of the ground's force: within its soles, then past them while what its trunk's bend and its
 * arms' circling take of its angular momentum lasts (Pratt et al. 2006's flywheel), at their lever
 * —, its holds keeping `kept` of each change of its velocity in the step it comes (`KEPT`); a step
 * a reaction after its capture point ξ = c + v/ω leaves what that brings back, to ξ, drawn back
 * before the edge — the teeter — and as much quicker; its feet holding on there until ξ runs
 * `teeter.reach` past them with no step left. The module's numbers are named as it names them.
 * Lengths in metres along the shove, from the ankles' line.
 */
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { G } from './ragdollBehaviourStand.fixture.ts'
import { type EdgeBody, WINDMILL_ACCEL } from './ragdollEdgeBody.fixture.ts'

export { edgeBody, type EdgeBody } from './ragdollEdgeBody.fixture.ts'

/** The module's numbers (`ragdollBalance.cpp`, `ragdollStep.cpp`, `ragdollEdge.cpp`): how far past
 *  what its momentum brings back ξ goes before a step, m; the share of the soles' rounding the
 *  reference may stand past them; a step's time in pendulum times and its bounds, s, the share of
 *  it its target follows ξ for, the steps in a row; the shortest step worth taking at an edge,
 *  legs; the circle's rise, s. */
const STEP_SLACK = 0.01
const LEAN_WITHIN = 0.5
const STEP_TIME = 0.9
const STEP_SHORTEST = 0.2
const STEP_LONGEST = 0.45
const STEP_RETARGET = 0.6
const MAX_STEPS = 4
const EDGE_STEP = 0.1
const CIRCLE_RISE = 0.2
/** Seconds a shove is followed; the hardest shove looked at for a window, N·s, and the spacing. */
const RUN = 3
const HARDEST = 150
const SPACING = 0.5

/** The share of a change of its velocity a standing body keeps in the step it comes
 *  (`ragdollDrive.cpp` holdBody): its stance aimed where its centre stood, a hold of 1 — 3 Hz,
 *  critically damped, a 60 Hz step — takes 2ω·dt / (1 + 2ω·dt + ω²·dt²) of it, a shove's and the
 *  ground's push alike: 0.64. Its pendulum then runs at √0.64 = 0.8 of ω, the capture point it
 *  reads short of the one it goes to. */
const HOLD = 2 * Math.PI * 3 * STEP
export const KEPT = 1 - (2 * HOLD) / (1 + 2 * HOLD + HOLD * HOLD)

/** A shove of `push` N·s followed along: the centre, its velocity and the one its holds follow; the
 *  momentum taken, the seconds past the feet with no step begun, the steps taken, both ankles, the
 *  step on its way (its foot, -1 none; seconds, span, start, target), the seconds it began
 *  teetering and lost its balance. */
function stanceOf(body: EdgeBody, push: number) {
  return {
    c: 0,
    v: push / body.mass,
    follow: 0,
    taken: 0,
    reacting: 0,
    steps: 0,
    feet: [0, 0],
    swing: -1,
    swingTime: 0,
    span: 1,
    from: 0,
    to: 0,
    teetered: undefined as number | undefined,
    lost: undefined as number | undefined,
  }
}
type Stance = ReturnType<typeof stanceOf>

const weightOf = (body: EdgeBody) => body.mass * G
/** How far its circle has come up at `t`, its teeter begun, smoothed. */
function circleAt(s: Stance, t: number) {
  if (s.teetered === undefined) return 0
  const rise = Math.min(1, (t - s.teetered) / CIRCLE_RISE)
  return rise * rise * (3 - 2 * rise)
}

/** The momentum `body` may take at `t`, its trunk's and its arms' as their circle comes up — their
 *  rate rising at `WINDMILL_ACCEL` —, and the lever it is spent at. */
function heldAt(body: EdgeBody, s: Stance, t: number) {
  const circle = body.slow > 0 ? circleAt(s, t) : 0,
    since = s.teetered === undefined ? 0 : t - s.teetered
  const rate = body.slow > 0 ? Math.min(1, (WINDMILL_ACCEL * since) / body.slow) : 0
  return {
    all: body.trunk + body.arms * rate * circle,
    lever: body.trunkLever + body.armsLever * circle,
  }
}

/** The line of the ground's force at `t` for the capture point `xi`, driven to the reference:
 *  within the soles, past them as the momentum left pays; and the soles' front. */
function pressureAt(body: EdgeBody, s: Stance, xi: number, t: number) {
  const standing = s.feet.filter((_, k) => k !== s.swing)
  const lead = maxOf(standing) + body.front
  const swung = s.swing < 0 ? 0 : s.to - s.feet[s.swing]
  const middle = (s.feet[0] + s.feet[1] + swung * Math.min(1, s.swingTime / s.span)) / 2
  const lean = s.teetered === undefined ? 0 : body.lean
  const behind = minOf(standing) - body.heel + body.pad * (1 - LEAN_WITHIN)
  const want = 2 * xi - Math.max(middle - lean, behind)
  if (want <= lead) return { lead, line: want }
  const held = heldAt(body, s, t),
    left = held.all - s.taken
  const pivot = left > 0 ? Math.min(want - lead, held.lever, left / (weightOf(body) * STEP)) : 0
  s.taken += weightOf(body) * pivot * STEP
  return { lead, line: lead + pivot }
}

/** How far past its soles ξ comes back by the momentum left, its trunk stopped again. */
function brought(body: EdgeBody, s: Stance, t: number) {
  const held = heldAt(body, s, t),
    left = held.all - s.taken
  if (held.lever <= 0 || left <= 0) return 0
  const lost = 1 - Math.exp((-body.omega * left) / (weightOf(body) * held.lever))
  return held.lever * lost * lost
}

/** Where a step from `from` to `xi` lands, its sole kept whole before the edge — drawn back, the
 *  teeter begins —, and whether it is worth taking: not drawn back, or `EDGE_STEP` of a leg. */
function landingOf(body: EdgeBody, s: Stance, xi: number, from: number, edge: number, t: number) {
  if (xi + body.ahead <= edge) return { to: xi, worth: true }
  s.teetered ??= t
  const to = edge - body.ahead
  return { to, worth: Math.abs(to - from) > EDGE_STEP * body.leg }
}

/** Starts a step of the foot behind toward `xi`; whether one is taken. */
function startStep(body: EdgeBody, s: Stance, xi: number, edge: number, t: number) {
  if (s.steps >= MAX_STEPS) return false
  const k = s.feet[0] <= s.feet[1] ? 0 : 1,
    from = s.feet[k]
  const { to, worth } = landingOf(body, s, xi, from, edge, t)
  if (!worth) return false
  const asked = Math.abs(xi - from),
    went = Math.abs(to - from)
  const span = Math.min(Math.max(STEP_TIME / body.omega, STEP_SHORTEST), STEP_LONGEST)
  Object.assign(s, { swing: k, swingTime: 0, from, to, steps: s.steps + 1 })
  s.span = asked > went ? Math.max(STEP_SHORTEST, (span * went) / asked) : span
  return true
}

/** The step on its way at `t`: its target following `xi` early on, landed at its end. */
function swingOn(body: EdgeBody, s: Stance, xi: number, edge: number, t: number) {
  s.swingTime += STEP
  if (s.swingTime / s.span < STEP_RETARGET) {
    const { to, worth } = landingOf(body, s, xi, s.from, edge, t)
    if (worth) s.to = to
  }
  if (s.swingTime < s.span) return
  s.feet[s.swing] = s.to
  s.swing = -1
}

/** One frame of the balance at `t` (`ragdollBalance.cpp` balance), then of the bodies: the
 *  ground's push, the holds keeping `kept` of what it and a shove change. */
function frame(body: EdgeBody, s: Stance, edge: number, t: number, kept: number) {
  const xi = s.c + s.v / body.omega
  const { lead, line } = pressureAt(body, s, xi, t)
  const out = xi - lead
  const past = s.swing < 0 && out > STEP_SLACK && out > brought(body, s, t) + STEP_SLACK
  s.reacting = past ? s.reacting + STEP : 0
  const steps = past && (s.steps > 0 || s.reacting > body.reaction)
  const answered = !past || (steps ? startStep(body, s, xi, edge, t) : s.steps < MAX_STEPS)
  if (!answered && !(s.teetered !== undefined && out < body.reach)) s.lost = t
  else if (s.swing >= 0) swingOn(body, s, xi, edge, t)
  const v = s.v + body.omega ** 2 * (s.c - line) * STEP
  s.v = s.follow + kept * (v - s.follow)
  s.follow = s.v
  s.c += s.v * STEP
}

/**
 * What a shove of `push` N·s does to `body` standing with its ankles `edge` behind a drop's edge,
 * `kept` of each change of its velocity carried by the body in its step (`KEPT`; 1, the law with no
 * hold taking any): the seconds after it that it began teetering and lost its balance (none:
 * never), and its steps.
 */
export function edgeRun(body: EdgeBody, edge: number, push: number, kept = KEPT) {
  const s = stanceOf(body, push)
  for (let f = 1; f * STEP <= RUN && s.lost === undefined; f++) frame(body, s, edge, f * STEP, kept)
  return { teetered: s.teetered, lost: s.lost, steps: s.steps }
}

/**
 * The shoves, N·s, `body` holds at an edge `edge` ahead of its ankles teetering — the least and the
 * most of the first run of them, and their middle (none: no shove does) —, `kept` as `edgeRun`.
 */
export function edgeWindow(body: EdgeBody, edge: number, kept = KEPT) {
  let low: number | undefined, high: number | undefined
  for (let push = SPACING; push <= HARDEST; push += SPACING) {
    const run = edgeRun(body, edge, push, kept)
    if (run.teetered !== undefined && run.lost === undefined) [low, high] = [low ?? push, push]
    else if (low !== undefined) break
  }
  return { low, high, middle: low === undefined ? undefined : (low + high!) / 2 }
}

/** The least shove, N·s, that steps `body`'s ankle past an edge `edge` ahead of it with no teeter
 *  — the least a body kept before it by its ankle alone is drawn back at (none: no shove does) —,
 *  `kept` as `edgeRun`. */
export function edgeStepsOff(body: EdgeBody, edge: number, kept = KEPT) {
  for (let push = SPACING; push <= HARDEST; push += SPACING)
    if (edgeRun({ ...body, ahead: 0 }, edge, push, kept).teetered !== undefined) return push
  return undefined
}
