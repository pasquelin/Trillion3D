/**
 * The shoves a balancing body holds at a drop's edge (`ragdollReflexes.h` laws 1, 7 and 9) in the
 * plane: the line's model (`ragdollEdgeWindow.fixture.ts`), its laws read across the shove's line
 * as well as along it, as the module runs them. Its soles stand `EdgeBody.width` to either side of
 * that line, the ground's force within their footprints' hull rounded by their radius
 * (`ragdollStep.cpp` outside), its stance's reference within `balance.leanWithin` of that rounding
 * every way (`ragdollBalance.cpp` stanceReference); past it, the force goes from the hull's nearest
 * point toward where it is asked, as far as the momentum its trunk and arms take that way pays —
 * the trunk bent `balance.hipSide` as far across its front, the arms' circle about the edge's line
 * turning it as far as that way runs out over the edge (`momentumOf`) —, each spend taken as a
 * way and a length, what is gone the length of their sum (`spend`). A catch runs from the rim of
 * the sole that stays (`runsWithout`, `landsAt`) and is set past where its capture point lands by
 * its rounding, with as much of its place across as leaves that point between its feet
 * (`caughtPlace`), on its own side of the other foot (`ownSide`), under its own hip beside it where
 * the stance there holds that point (`besideHip`), drawn back before the edge along
 * its way out (`drawnBack`); the leg farther from that point steps (`chooseLeg`, its rule of the
 * leg on that point's side — `step.aside` — left out). The rest — its pendulum, its reaction, its
 * steps' time, its stumble's count, its teeter's lean and reach — is the line's, and what the line
 * leaves out it leaves out too: whether a leg bears it (`bears`), how far a leg reaches
 * (`stepReach`), its ankles' push. Lengths in metres from the ankles' middle, along the shove
 * toward the edge, and across it toward the body's right.
 */
import { STEP } from './ragdollBehaviour.fixture.ts'
import {
  broughtBy,
  canStep,
  goesOn,
  heldAt,
  RUN,
  swingOn,
  ungainedWith,
  weightOf,
  type EdgeBody,
} from './ragdollEdgeWindow.fixture.ts'

/** A point or a way on the ground: along the shove, across it. */
type P = readonly [number, number]
const plus = (p: P, q: P, k = 1): P => [p[0] + q[0] * k, p[1] + q[1] * k]
const dot = (p: P, q: P) => p[0] * q[0] + p[1] * q[1]
const size = (p: P) => Math.hypot(p[0], p[1])
const unit = (p: P): P => (size(p) > 0 ? [p[0] / size(p), p[1] / size(p)] : [0, 0])

/** The halvings that find how much of its place across a catch keeps (`ragdollStep.cpp`
 *  PLACE_HALVINGS): to a 256th of it. */
const PLACE_HALVINGS = 8

/** The turn from `o` through `p` to `r`: twice their triangle's area, signed. */
const turn = (o: P, p: P, r: P) => (p[0] - o[0]) * (r[1] - o[1]) - (p[1] - o[1]) * (r[0] - o[0])

/** Whether `q` stands within the hull of `points`: within a triangle of three of them that do not
 *  stand on one line — their triangles' union is their hull. */
function within(points: readonly P[], q: P) {
  return points.some((a, i) =>
    points.slice(i + 1).some((b, j) =>
      points.slice(i + j + 2).some((c) => {
        const whole = turn(a, b, c)
        const parts = [turn(a, b, q), turn(b, c, q), turn(c, a, q)]
        return whole !== 0 && parts.every((part) => part * whole >= 0)
      }),
    ),
  )
}

/** How far `q` stands outside the hull of `points`, and its nearest point of it (`ragdollStep.cpp`
 *  outside): none within it; else the nearest of the segments between any two, one point alone
 *  its own. */
function outside(points: readonly P[], q: P) {
  let off = Infinity,
    nearest = q
  for (const [i, a] of points.entries())
    for (const b of points.slice(i)) {
      const edge = plus(b, a, -1),
        long = dot(edge, edge)
      const t = long > 0 ? Math.min(Math.max(dot(plus(q, a, -1), edge) / long, 0), 1) : 0
      const at = plus(a, edge, t),
        far = size(plus(q, at, -1))
      if (far < off) [off, nearest] = [far, at]
    }
  return within(points, q) ? { off: 0, nearest: q } : { off, nearest }
}

/** A shove of `push` N·s followed in the plane, as the line's: every length a point or a way — what
 *  its trunk and arms took too, a way and a length —, and the leg that stepped last. */
function stanceOf(body: EdgeBody, push: number) {
  return {
    c: [0, 0] as P,
    v: [push / body.mass, 0] as P,
    taken: [0, 0] as P,
    reacting: 0,
    steps: 0,
    lead: 0,
    ungained: 0,
    last: -1,
    feet: [
      [0, -body.width],
      [0, body.width],
    ] as P[],
    swing: -1,
    swingTime: 0,
    span: 1,
    from: [0, 0] as P,
    to: [0, 0] as P,
    teetered: undefined as number | undefined,
    lost: undefined as number | undefined,
  }
}
type Stance = ReturnType<typeof stanceOf>

/** The footprints of its soles down: each sole's ends about its ankle, along the shove. */
const supportOf = (body: EdgeBody, s: Stance) =>
  s.feet
    .filter((_, k) => k !== s.swing)
    .flatMap((f) => [plus(f, [body.front - body.pad, 0]), plus(f, [body.pad - body.heel, 0])])

/** Its stance's reference over `support`: the middle of its ankles — the one on its way as far as
 *  its time —, leant back from the edge as it teeters, within `balance.leanWithin` of its soles'
 *  rounding every way (`ragdollBalance.cpp` stanceReference): on one sole, beside it. */
function referenceOf(body: EdgeBody, s: Stance, support: readonly P[]) {
  const swung = s.swing < 0 ? ([0, 0] as P) : plus(s.to, s.feet[s.swing], -1)
  const share = s.swing < 0 ? 0 : Math.min(1, s.swingTime / s.span)
  const middle = plus(plus(s.feet[0], s.feet[1]), swung, share)
  const asked: P = [middle[0] / 2 - (s.teetered === undefined ? 0 : body.lean), middle[1] / 2]
  const { off, nearest } = outside(support, asked),
    leant = body.pad * body.leanWithin
  return off > leant ? plus(nearest, plus(asked, nearest, -1), leant / off) : asked
}

/** How far its trunk bends toward `way`, a share of a bend forward — `balance.hipSide` as far
 *  across, `balance.hipBack` as far back —, and how far its arms' circle about the edge's line
 *  turns it that way (`ragdollBalance.cpp` bendWay, momentumOf). */
const sharesOf = (body: EdgeBody, way: P) => ({
  share: Math.hypot(way[0] * (way[0] < 0 ? body.hipBack : 1), way[1] * body.hipSide),
  tips: Math.max(0, way[0]),
})

/** The ground's force at `t` for the capture point `xi` over `support`: where the stance asks it,
 *  within the soles' rounding; past it, from their nearest point toward where it is asked, by their
 *  rounding and as far as the momentum its trunk and arms take that way pays — what it spends
 *  taken, a way and a length (`ragdollBalance.cpp` spend) —; and that way. */
function pressureAt(body: EdgeBody, s: Stance, xi: P, support: readonly P[], t: number) {
  const want = plus(plus(xi, xi), referenceOf(body, s, support), -1)
  const { off, nearest } = outside(support, want),
    way = unit(plus(want, nearest, -1))
  if (off <= body.pad) return { line: want, way }
  const { share, tips } = sharesOf(body, way)
  const held = heldAt(body, s, t, share, tips),
    left = held.all - size(s.taken)
  const pivot = left > 0 ? Math.min(off - body.pad, held.lever, left / (weightOf(body) * STEP)) : 0
  s.taken = plus(s.taken, way, weightOf(body) * pivot * STEP)
  return { line: plus(nearest, way, body.pad + pivot), way }
}

/** What of leg `k`'s place across the shove a catch keeps, its foot aimed at `aimed` as its capture
 *  point runs along `way`, the other ankle at `other` (`ragdollStep.cpp` caughtPlace): none ahead
 *  along that way, all behind it, and across it no more than leaves that point within
 *  `balance.leanWithin` of its sole's rounding of the line from the other ankle to its own. */
function caughtPlace(body: EdgeBody, k: number, aimed: P, way: P, other: P): P {
  const place: P = [0, k === 0 ? -body.width : body.width],
    along = dot(place, way)
  const behind = plus([0, 0], way, Math.min(along, 0)),
    across = plus(place, way, -along)
  const end = (share: number) => plus(plus(aimed, behind), across, share)
  const apart = (share: number) => outside([other, end(share)], aimed).off
  const most = body.leanWithin * body.pad
  if (size(across) === 0 || apart(1) <= most) return plus(behind, across)
  let kept = 0,
    past = 1
  for (let h = 0; h < PLACE_HALVINGS; h++) {
    const share = (kept + past) / 2
    if (apart(share) <= most) kept = share
    else past = share
  }
  return plus(behind, across, kept)
}

/** `to`, held on leg `k`'s own side of the other ankle `other` across the body's right, their
 *  soles' roundings apart: no leg crosses over the other (`ragdollStep.cpp` ownSide). */
function ownSide(body: EdgeBody, k: number, to: P, other: P): P {
  const side = k === 0 ? -1 : 1,
    short = body.apart - (to[1] - other[1]) * side
  return short > 0 ? [to[0], to[1] + side * short] : to
}

/** `to`, set out to leg `k`'s own side of the other ankle `other` as far as the pose stands the two
 *  apart, where it stood nearer — under its own hip — wherever the stance its soles then make
 *  (`supportOf`) holds `aimed` within `balance.leanWithin` of their rounding; else `to`, its fall
 *  across asking it nearer (`ragdollStep.cpp` besideHip). */
function besideHip(body: EdgeBody, s: Stance, k: number, aimed: P, to: P, other: P): P {
  const side = k === 0 ? -1 : 1,
    short = 2 * body.width - (to[1] - other[1]) * side
  if (short <= 0) return to
  const wide: P = [to[0], to[1] + side * short]
  const soles = supportOf(body, { ...s, feet: [other, wide], swing: -1 })
  return outside(soles, aimed).off <= body.leanWithin * body.pad ? wide : to
}

/** Where a step of leg `k` sets its ankle to catch `xi`, `left` seconds before its foot comes
 *  down, the soles that stay `stays` (`ragdollStep.cpp` aimedFor, reachOf): where that point
 *  lands, running from their rim nearest it as e^(ω·t) (`runsFrom`, `landsAt`), past it along its
 *  way by its sole's rounding, with what of its place a catch keeps (`caughtPlace`), on its own
 *  side of the other ankle (`ownSide`), under its own hip beside it where the stance there holds
 *  that point (`besideHip`). */
function targetOf(body: EdgeBody, s: Stance, k: number, xi: P, stays: readonly P[], left: number) {
  const { nearest } = outside(stays, xi),
    way = unit(plus(xi, nearest, -1))
  const runs = plus(nearest, way, body.pad)
  const lands = plus(runs, plus(xi, runs, -1), Math.exp(body.omega * Math.max(left, 0)))
  const aimed = plus(lands, way, body.pad),
    other = s.feet[1 - k]
  const caught = ownSide(body, k, plus(aimed, caughtPlace(body, k, aimed, way, other)), other)
  return besideHip(body, s, k, aimed, caught, other)
}

/** Where a step from `from` to `aimed` lands, its sole kept whole before the edge — drawn back
 *  along its way out, the teeter begins (`ragdollEdge.cpp` drawnBack) —, and whether it is worth
 *  taking: not drawn back, or going `teeter.least` at least. */
function landingOf(body: EdgeBody, s: Stance, aimed: P, from: P, edge: number, t: number) {
  if (aimed[0] + body.ahead <= edge) return { to: aimed, worth: true }
  s.teetered ??= t
  const to: P = [edge - body.ahead, aimed[1]]
  return { to, worth: size(plus(to, from, -1)) > body.least }
}

/** The leg that steps to catch `xi`: the one farther from it — the two within `step.even` of their
 *  width across as far, the one that did not step last (`ragdollStep.cpp` chooseLeg). */
function legOf(body: EdgeBody, s: Stance, xi: P) {
  const [a, b] = s.feet.map((f) => size(plus(xi, f, -1)))
  const width = Math.abs(s.feet[1][1] - s.feet[0][1])
  if (Math.abs(a - b) < body.step.even * width) return s.last === 0 ? 1 : 0
  return a > b ? 0 : 1
}

/** Starts a step toward `xi`, `out` past the soles, as the line's; whether one is taken: of the leg
 *  farther from that point (`legOf`), aimed from the rim of the sole that stays
 *  (`ragdollStep.cpp` runsWithout, planStep), its foot set aside as a catch sets it
 *  (`targetOf`). */
function startStep(body: EdgeBody, s: Stance, xi: P, out: number, edge: number, t: number) {
  const { time, shortest, longest } = body.step
  const run = ungainedWith(s, out)
  if (!goesOn(body, run, out, shortest)) return false
  const k = legOf(body, s, xi),
    from = s.feet[k]
  const span = Math.min(Math.max(time / body.omega, shortest), longest)
  const aimed = targetOf(body, s, k, xi, supportOf(body, { ...s, swing: k }), span)
  const { to, worth } = landingOf(body, s, aimed, from, edge, t)
  if (!worth) return false
  const asked = size(plus(aimed, from, -1)),
    went = size(plus(to, from, -1))
  s.lead = s.steps > 0 ? Math.min(s.lead, out) : out
  Object.assign(s, { swing: k, last: k, swingTime: 0, from, to, steps: s.steps + 1, ungained: run })
  s.span = asked > went ? Math.max(shortest, (span * went) / asked) : span
  return true
}

/** One frame of the balance at `t` (`ragdollBalance.cpp` balance), then of the bodies — the
 *  ground's push, whole —, as the line's: `out` how far ξ stands past its soles' rounding, what its
 *  trunk and arms bring back of it read the way the pressure goes; a step on its way aimed from the
 *  rim of the soles down, `support` (`swingOn`). */
function frame(body: EdgeBody, s: Stance, edge: number, t: number) {
  const xi: P = [s.c[0] + s.v[0] / body.omega, s.c[1] + s.v[1] / body.omega]
  const support = supportOf(body, s)
  const { line, way } = pressureAt(body, s, xi, support, t)
  const out = outside(support, xi).off - body.pad,
    { share, tips } = sharesOf(body, way)
  const back = () => broughtBy(body, heldAt(body, s, t, share, tips), size(s.taken))
  const past = s.swing < 0 && out > body.slack && out > back() + body.slack
  s.reacting = past ? s.reacting + STEP : 0
  const steps = past && (s.steps > 0 || s.reacting > body.reaction)
  const answered = !past || (steps ? startStep(body, s, xi, out, edge, t) : canStep(body, s, out))
  if (!answered && !(s.teetered !== undefined && out < body.reach)) s.lost = t
  else if (s.swing >= 0)
    swingOn(body, s, (left) =>
      landingOf(body, s, targetOf(body, s, s.swing, xi, support, left), s.from, edge, t),
    )
  const pull = body.omega ** 2
  s.v = [s.v[0] + pull * (s.c[0] - line[0]) * STEP, s.v[1] + pull * (s.c[1] - line[1]) * STEP]
  s.c = plus(s.c, s.v, STEP)
}

/**
 * What a shove of `push` N·s does to `body` standing with its ankles `edge` behind a drop's edge,
 * in the plane: the seconds after it that it began teetering and lost its balance (none: never),
 * and its steps — read by `edgeWindow` and `edgeStepsOff` as the line's run is.
 */
export function edgeRunPlane(body: EdgeBody, edge: number, push: number) {
  const s = stanceOf(body, push)
  for (let f = 1; f * STEP <= RUN && s.lost === undefined; f++) frame(body, s, edge, f * STEP)
  return { teetered: s.teetered, lost: s.lost, steps: s.steps }
}
