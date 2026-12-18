/**
 * The shoves a balancing body holds at a drop's edge (`ragdollReflexes.h` laws 1, 7 and 9), worked
 * out from its build and its tuning (`edgeBody`), never read from a run: the linear inverted
 * pendulum along the shove as the module runs it — its centre c pushed by ω²·(c − p), p the line
 * of the ground's force: within its soles, then past them while what its trunk's bend and its
 * arms' circling take of its angular momentum lasts (Pratt et al. 2006's flywheel), at their lever
 * —, its holds giving it no momentum of their own (`ragdollDrive.cpp` takeBack): a shove and the
 * ground's push felt whole, its pendulum at its own rate ω; a step
 * a reaction after its capture point ξ = c + v/ω leaves what that brings back, to ξ, drawn back
 * before the edge — the teeter — and as much quicker; its feet holding on there until ξ runs
 * `teeter.reach` past them with no step left. Its numbers are its tuning's, as the module reads
 * them (`edgeBody`). Lengths in metres along the shove, from the ankles' line. A step is aimed
 * where ξ comes to as its foot comes down, running from the soles' front as e^(ω·t), past it by its
 * sole's rounding (`ragdollStep.cpp` aimedFor) — along the shove the sole it leaves the body on
 * stands as far ahead as both —, and the stumble gives up after `step.most` steps in a row that do
 * not gain on ξ, or once no steps could catch it (`goesOn`). Its soles and its catch on one line;
 * the same laws read across it too: `ragdollEdgePlane.fixture.ts`.
 */
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { G, STEP } from './ragdollBehaviour.fixture.ts'
import { edgeBody, trunkLever, type EdgeBody } from './ragdollEdgeBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

export { edgeBody, type EdgeBody }

/** Seconds a shove is followed; the hardest shove looked at for a window, N·s, and the spacing. */
const RUN = 3
const HARDEST = 150
const SPACING = 0.5

/** A shove of `push` N·s followed along: the centre and its velocity; the
 *  momentum taken, the seconds past the feet with no step begun, the steps taken, the least ξ
 *  stood past the soles as one was taken and the steps in a row up to the last that did not gain
 *  on it (`ragdollReflexes.h` Reflexes::lead, ungained), both ankles, the step on its way (its
 *  foot, -1 none; seconds, span, start, target), the seconds it began teetering and lost its
 *  balance. */
function stanceOf(body: EdgeBody, push: number) {
  return {
    c: 0,
    v: push / body.mass,
    taken: 0,
    reacting: 0,
    steps: 0,
    lead: 0,
    ungained: 0,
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
/** What its momentum and its stumble read of a stance, along the line or in the plane. */
type Count = Pick<Stance, 'teetered' | 'reacting' | 'steps' | 'lead' | 'ungained'>

export const weightOf = (body: EdgeBody) => body.mass * G
/** How far `body`'s circle has come up at `t`, its teeter begun, smoothed. */
function circleAt(body: EdgeBody, s: Count, t: number) {
  if (s.teetered === undefined) return 0
  const rise = Math.min(1, (t - s.teetered) / body.circle)
  return rise * rise * (3 - 2 * rise)
}

/** The momentum `body` may take at `t`, its trunk's and its arms' as their circle comes up — their
 *  rate rising at its `accel` —, and the lever it is spent at: toward a way its trunk bends
 *  `share` as far as forward and its arms' circle turns it `tips` as far as out over the edge
 *  (`ragdollBalance.cpp` momentumOf; along the shove, both 1). */
export function heldAt(body: EdgeBody, s: Count, t: number, share = 1, tips = 1) {
  const circle = body.slow > 0 ? circleAt(body, s, t) : 0,
    since = s.teetered === undefined ? 0 : t - s.teetered
  const rate = body.slow > 0 ? Math.min(1, (body.accel * since) / body.slow) : 0
  return {
    all: body.trunk * share + body.arms * rate * circle * tips,
    lever: trunkLever(body, share) + body.armsLever * circle * tips,
  }
}

/** The line of the ground's force at `t` for the capture point `xi`, driven to its stance's
 *  reference: within the soles, past them as the momentum left pays; and the soles' front. */
function pressureAt(body: EdgeBody, s: Stance, xi: number, t: number) {
  const standing = s.feet.filter((_, k) => k !== s.swing)
  const lead = maxOf(standing) + body.front
  const swung = s.swing < 0 ? 0 : s.to - s.feet[s.swing]
  const middle = (s.feet[0] + s.feet[1] + swung * Math.min(1, s.swingTime / s.span)) / 2
  const lean = s.teetered === undefined ? 0 : body.lean
  const behind = minOf(standing) - body.heel + body.pad * (1 - body.leanWithin)
  const want = 2 * xi - Math.max(middle - lean, behind)
  if (want <= lead) return { lead, line: want }
  const held = heldAt(body, s, t),
    left = held.all - s.taken
  const pivot = left > 0 ? Math.min(want - lead, held.lever, left / (weightOf(body) * STEP)) : 0
  s.taken += weightOf(body) * pivot * STEP
  return { lead, line: lead + pivot }
}

/** How far past its soles ξ comes back by the momentum `held` leaves past what was `taken`, its
 *  trunk stopped again (`ragdollBalance.cpp` brought). */
export function broughtBy(body: EdgeBody, held: { all: number; lever: number }, taken: number) {
  const left = held.all - taken
  if (held.lever <= 0 || left <= 0) return 0
  const lost = 1 - Math.exp((-body.omega * left) / (weightOf(body) * held.lever))
  return held.lever * lost * lost
}

/** Where a step from `from` to `xi` lands, its sole kept whole before the edge — drawn back, the
 *  teeter begins —, and whether it is worth taking: not drawn back, or past `body.least`. */
function landingOf(body: EdgeBody, s: Stance, xi: number, from: number, edge: number, t: number) {
  if (xi + body.ahead <= edge) return { to: xi, worth: true }
  s.teetered ??= t
  const to = edge - body.ahead
  return { to, worth: Math.abs(to - from) > body.least }
}

/** The steps in a row that do not gain on ξ, `out` past the soles, with the one taken now
 *  (`ragdollStep.cpp` ungainedWith). */
export function ungainedWith(s: Count, out: number) {
  return s.steps > 0 && out >= s.lead ? s.ungained + 1 : 1
}

/** Whether the stumble goes on with the `run`-th step in a row that does not gain, ξ `out` past the
 *  soles and its foot down `wait` from now (`ragdollStep.cpp` goesOn): no more than `step.most`,
 *  and ξ within what steps of `step.shortest`, each a stride past the last (`EdgeBody.stride`),
 *  could ever catch. Where the module reads more, the line and the plane leave it out: it tries its
 *  stumble's first step whatever comes of it (`r.steps == 0`), where this asks it of the first too;
 *  it judges ξ by three steps in turn, each gaining what its leg carries its foot through in that
 *  step's time, a stride at most (`gainOf`), where this has every step gain a whole stride; and it
 *  waits the step's own span at its pace (`plan.span * plan.pace`), where this waits
 *  `step.shortest`. Measured on the test humanoid at the teeter tests' edge, the hardest shove
 *  this holds in the plane is the module's to half a newton-second (34.0 N·s; the module holds
 *  34.0 and loses 34.5): those gaps do not bind there. */
export function goesOn(body: EdgeBody, run: number, out: number, wait: number) {
  const { shortest, most } = body.step
  const caught = out * Math.exp(body.omega * wait) * (1 - Math.exp(-body.omega * shortest))
  return run <= most && caught <= body.stride
}

/** Whether a step could catch ξ, `out` past the soles, its reaction still running
 *  (`ragdollStep.cpp` canStep). */
export function canStep(body: EdgeBody, s: Count, out: number) {
  const wait = Math.max(body.reaction - s.reacting, 0) + body.step.shortest
  return goesOn(body, ungainedWith(s, out), out, wait)
}

/** Where a step is aimed at ξ `xi`, `left` seconds before its foot comes down, the soles' front at
 *  `lead`: where ξ comes to, running from that front as e^(ω·t), past it by its sole's rounding
 *  (`ragdollStep.cpp` landsAt, aimedFor). */
const aimedFor = (body: EdgeBody, xi: number, lead: number, left: number) =>
  lead + (xi - lead) * Math.exp(body.omega * Math.max(left, 0)) + body.pad

/** Starts a step of the foot behind toward `xi`, `out` past the soles' front `lead`; whether one
 *  is taken. */
function startStep(
  body: EdgeBody,
  s: Stance,
  xi: number,
  lead: number,
  out: number,
  edge: number,
  t: number,
) {
  const { time, shortest, longest } = body.step
  const run = ungainedWith(s, out)
  if (!goesOn(body, run, out, shortest)) return false
  const k = s.feet[0] <= s.feet[1] ? 0 : 1,
    from = s.feet[k]
  const span = Math.min(Math.max(time / body.omega, shortest), longest)
  const aimed = aimedFor(body, xi, lead, span)
  const { to, worth } = landingOf(body, s, aimed, from, edge, t)
  if (!worth) return false
  const asked = Math.abs(aimed - from),
    went = Math.abs(to - from)
  s.lead = s.steps > 0 ? Math.min(s.lead, out) : out
  Object.assign(s, { swing: k, swingTime: 0, from, to, steps: s.steps + 1, ungained: run })
  s.span = asked > went ? Math.max(shortest, (span * went) / asked) : span
  return true
}

/** The step on its way, a step on, along the line or in the plane: its target following early on
 *  where `landing` sets it, given the seconds left before its foot comes down — where ξ comes to,
 *  drawn back before the edge —, landed at its end. */
export function swingOn<F>(
  body: EdgeBody,
  s: { swingTime: number; span: number; swing: number; feet: F[]; to: F },
  landing: (left: number) => { to: F; worth: boolean },
) {
  s.swingTime += STEP
  if (s.swingTime / s.span < body.step.retarget) {
    const { to, worth } = landing(s.span - s.swingTime)
    if (worth) s.to = to
  }
  if (s.swingTime < s.span) return
  s.feet[s.swing] = s.to
  s.swing = -1
}

/** One frame of the balance at `t` (`ragdollBalance.cpp` balance), then of the bodies: the
 *  ground's push, whole. */
function frame(body: EdgeBody, s: Stance, edge: number, t: number) {
  const xi = s.c + s.v / body.omega
  const { lead, line } = pressureAt(body, s, xi, t)
  const out = xi - lead
  const back = () => broughtBy(body, heldAt(body, s, t), s.taken)
  const past = s.swing < 0 && out > body.slack && out > back() + body.slack
  s.reacting = past ? s.reacting + STEP : 0
  const steps = past && (s.steps > 0 || s.reacting > body.reaction)
  const answered =
    !past || (steps ? startStep(body, s, xi, lead, out, edge, t) : canStep(body, s, out))
  if (!answered && !(s.teetered !== undefined && out < body.reach)) s.lost = t
  else if (s.swing >= 0)
    swingOn(body, s, (left) => landingOf(body, s, aimedFor(body, xi, lead, left), s.from, edge, t))
  s.v += body.omega ** 2 * (s.c - line) * STEP
  s.c += s.v * STEP
}

/**
 * What a shove of `push` N·s does to `body` standing with its ankles `edge` behind a drop's edge:
 * the seconds after it that it began teetering and lost its balance (none: never), and its steps.
 */
function edgeRun(body: EdgeBody, edge: number, push: number) {
  const s = stanceOf(body, push)
  return runOf(s, (t) => frame(body, s, edge, t))
}

/** The run of the stance `s`, along the line or in the plane: `frame` told each step's seconds for
 *  `RUN` seconds, until it lost its balance; the seconds it began teetering and lost it, and its
 *  steps. */
export function runOf(
  s: { teetered: number | undefined; lost: number | undefined; steps: number },
  frame: (t: number) => void,
) {
  for (let f = 1; f * STEP <= RUN && s.lost === undefined; f++) frame(f * STEP)
  return { teetered: s.teetered, lost: s.lost, steps: s.steps }
}

/** A shove's run at an edge, as the line or the plane reads its laws: the seconds it began
 *  teetering and lost its balance (none: never). */
type EdgeRun = (
  body: EdgeBody,
  edge: number,
  push: number,
) => { teetered: number | undefined; lost: number | undefined }

/**
 * The shoves, N·s, `body` holds at an edge `edge` ahead of its ankles teetering — the least and the
 * most of the first run of them, and their middle (none: no shove does) —, as `run` reads them.
 */
export function edgeWindow(body: EdgeBody, edge: number, run: EdgeRun = edgeRun) {
  let low: number | undefined, high: number | undefined
  for (let push = SPACING; push <= HARDEST; push += SPACING) {
    const { teetered, lost } = run(body, edge, push)
    if (teetered !== undefined && lost === undefined) [low, high] = [low ?? push, push]
    else if (low !== undefined) break
  }
  return { low, high, middle: low === undefined ? undefined : (low + high!) / 2 }
}

/** The middle of the shoves `ragdoll` holds teetering at an edge `edge` ahead of its ankles, N·s
 *  (`edgeWindow`), as its `teeter` and `windmill`. */
export function heldShove(ragdoll: Ragdoll, edge: number, teeter = 1, windmill = 1) {
  const body = edgeBody(ragdoll, { teeter, windmill })
  const { middle } = edgeWindow(body, edge)
  assert.ok(middle !== undefined, `a shove it holds at the edge: ${JSON.stringify(body)}`)
  return middle
}

/** The least shove, N·s, that steps `body`'s ankle past an edge `edge` ahead of it with no teeter
 *  — the least a body kept before it by its ankle alone is drawn back at (none: no shove does) —,
 *  as `run` reads it. */
export function edgeStepsOff(body: EdgeBody, edge: number, run: EdgeRun = edgeRun) {
  for (let push = SPACING; push <= HARDEST; push += SPACING)
    if (run({ ...body, ahead: 0 }, edge, push).teetered !== undefined) return push
  return undefined
}
