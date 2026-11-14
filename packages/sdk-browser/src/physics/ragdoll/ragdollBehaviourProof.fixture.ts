/**
 * A row of the catalogue proven by one number: the row shown as it says (`staged`, `ragdoll.show`)
 * beside the same body left alone — or, for a row that does something to the body, the same body
 * given it and asked otherwise —, one number of the showing that the behaviour moves and nothing
 * else does; the row shown as it says is checked as the catalogue's runner checks it too (its
 * events, its end). The measures, a proof (`proof`) and the test each proof of a table runs
 * (`prove`); the tables are each family's (`ragdollBehaviourProofs*.fixture.ts`), and
 * `ragdollBehaviourProofs.test.ts` checks that every row they owe is in one of them.
 * Lengths in metres, measured on the test humanoid, its front -z and its right +x.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type { RagdollRole } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollState,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { angleOf, dot, lineOf, STEP, UP, WAYS } from './ragdollBehaviour.fixture.ts'
import { otherSeen } from './ragdollBehaviourBodies.fixture.ts'
import { n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import {
  flatGap,
  seen,
  solesOf,
  tiltOf,
  type Hook,
  type Seen,
  type Showing,
} from './ragdollBehaviourStand.fixture.ts'
import type { RagdollPerformParams } from './ragdollTypes.ts'

type Way = keyof typeof WAYS
/** How far `v` lies along the humanoid's `way`. */
const along = (v: Vector3, way: Way) => dot(v, new Vector3(...WAYS[way]))

/** What a measure reads of a showing: all but the events it told, which `prove` checks itself — and
 *  which another body's showing (`otherSeen`) never heard. */
type Shown = Omit<Seen, 'told'>
/** One number of a showing, greater the more the behaviour shows; `lines` when it reads each part's
 *  capsule line frame by frame (`Seen.lines`), which a showing records only when asked. */
interface Measure {
  readonly what: string
  readonly of: (seen: Shown) => number
  readonly lines?: true
}
const last = (s: Shown) => s.frames[s.frames.length - 1]

/** How far along `way` its part of `role` ends, m. */
export const ends = (role: RagdollRole, way: Way, side: -1 | 1 = 1): Measure => ({
  what: `its ${role} ends ${way}`,
  of: (s) => along(last(s)[rankOf(s.ragdoll, role, side)], way),
})
/** The farthest along `way` its part of `role` gets, m. */
export const reaches = (role: RagdollRole, way: Way, side: -1 | 1 = 1): Measure => ({
  what: `its ${role} reaches ${way}`,
  of: (s) => maxOf(s.frames.map((f) => along(f[rankOf(s.ragdoll, role, side)], way))),
})
/** How far its part of `role` travels about its pelvis — its pelvis, in the world —, m. */
export const travels = (role: RagdollRole, side: -1 | 1 = 1): Measure => ({
  what: `its ${role} travels`,
  of(s) {
    const k = rankOf(s.ragdoll, role, side)
    const about = (f: Vector3[]) => (k ? f[k].clone().sub(f[0]) : f[k])
    return s.frames.reduce(
      (sum, f, at) => sum + (at ? about(f).distanceTo(about(s.frames[at - 1])) : 0),
      0,
    )
  },
})
/** The fastest its part of `role` moves in a frame, m/s. */
export const fastest = (role: RagdollRole, side: -1 | 1 = 1): Measure => ({
  what: `its ${role} moves fast`,
  of(s) {
    const k = rankOf(s.ragdoll, role, side)
    return maxOf(s.frames.map((f, at) => (at ? f[k].distanceTo(s.frames[at - 1][k]) / STEP : 0)))
  },
})
/** How near — `-1`: how far — its parts of `a` and `b` end, m. */
export const closes = (a: RagdollRole, b: RagdollRole, sign = 1): Measure => ({
  what: `its ${a} and its ${b} end ${sign > 0 ? 'nearer' : 'farther'}`,
  of(s) {
    const [p, q] = [a, b].map((role) => last(s)[rankOf(s.ragdoll, role, 1)])
    return -sign * p.distanceTo(q)
  },
})
/** How near its parts of `a` and `b` come at their nearest over the showing, m: minus the least
 *  distance between their centres. */
export const nearest = (a: RagdollRole, b: RagdollRole): Measure => ({
  what: `its ${a} comes near its ${b}`,
  of(s) {
    const [p, q] = [a, b].map((role) => rankOf(s.ragdoll, role, 1))
    return maxOf(s.frames.map((f) => -f[p].distanceTo(f[q])))
  },
})
/** The most its part of `role` bends `way` on the part it hangs from over the showing: their
 *  capsules' lines apart along `way` — the sine of the bend, near it in radians for a small one. */
export const bends = (role: RagdollRole, way: Way): Measure => ({
  what: `its ${role} bends ${way}`,
  lines: true,
  of(s) {
    const k = rankOf(s.ragdoll, role)
    const parent = s.ragdoll.asset.parts[k].parent
    return maxOf(s.lines.map((f) => along(f[k].clone().sub(f[parent]), way)))
  },
})
/** Whether it ends in `state`. */
export const is = (state: RagdollState): Measure => ({
  what: `it is ${state}`,
  of: (s) => Number(s.ragdoll.is(state)),
})
/** How far its part of `role` ends folded on the part it hangs from, rad: the angle between their
 *  capsules' lines. */
export const folds = (role: RagdollRole): Measure => ({
  what: `its ${role} ends folded`,
  of(s) {
    const k = rankOf(s.ragdoll, role)
    return angleOf(lineOf(s.ragdoll, k), lineOf(s.ragdoll, s.ragdoll.asset.parts[k].parent))
  },
})
/** How near its legs end to a fold of `hip` at the hips and `knee` at the knees from standing, rad:
 *  minus the mean, over both legs, of how far each hip's fold — its thigh's line off straight down
 *  its pelvis's — and each knee's — its calf's line off its thigh's — ends from them. */
export const legsFolded = (hip: number, knee: number): Measure => ({
  what: `its legs end folded ${hip} at the hips and ${knee} at the knees`,
  of(s) {
    const r = s.ragdoll
    let off = 0
    for (const side of [-1, 1] as const) {
      const [thigh, calf] = [rankOf(r, 'thigh', side), rankOf(r, 'calf', side)]
      off += Math.abs(Math.PI - angleOf(lineOf(r, 0), lineOf(r, thigh)) - hip)
      off += Math.abs(angleOf(lineOf(r, thigh), lineOf(r, calf)) - knee)
    }
    return -off / 4
  },
})
/** How far its soles end tilted off level, rad: the mean of both (`tiltOf`). */
export const solesTilt: Measure = {
  what: 'its soles end tilted',
  of: (s) => mean(solesOf(s.ragdoll).map((k) => tiltOf(s.ragdoll, k))),
}
/** How near a sole's lowest point stands to a step's top to stand on it, m. */
const ON_TOP = 0.02
/** How long a sole stands on the top of the scene's `step` — `rise` heights high, its near face
 *  `ahead` legs past its soles' front, `run` legs deep along its front —, s: its lowest point, its
 *  capsule level, within `ON_TOP` of that top, over it. */
export const standsOn = (step: { rise: number; ahead: number; run: number }): Measure => ({
  what: 'a sole stands on the step',
  of(s) {
    const { measures, asset } = s.ragdoll
    const top = step.rise * measures.height,
      near = -(measures.toe + step.ahead * measures.leg),
      far = near - step.run * measures.leg
    const soles = solesOf(s.ragdoll)
    const on = (c: Vector3, k: number) =>
      Math.abs(c.y - asset.parts[k].radius - top) < ON_TOP &&
      c.z < near + ON_TOP &&
      c.z > far - ON_TOP
    return s.frames.filter((f) => soles.some((k) => on(f[k], k))).length * STEP
  },
})
/** `by` the other way: the less of it, the more the behaviour shows. */
export const less = (by: Measure): Measure => ({ what: `${by.what} less`, of: (s) => -by.of(s) })
/** How soon it has fallen, s. */
export const sooner: Measure = { what: 'it has fallen sooner', of: (s) => -s.fell * STEP }
/** How far apart across its front its left and right parts of `role` end, m. */
export const apart = (role: RagdollRole): Measure => ({
  what: `its ${role}s end apart across`,
  of(s) {
    const [left, right] = ([-1, 1] as const).map((side) =>
      along(last(s)[rankOf(s.ragdoll, role, side)], 'right'),
    )
    return Math.abs(right - left)
  },
})
/** How near the ground — its top at 0 — a part's capsule centre comes as the body lands on it, m:
 *  some capsule's radius. */
const LANDS = 0.15
/** The frame the body first comes down on the ground: a part's centre within `LANDS` of it; its
 *  last, if never. */
function landing(s: Shown) {
  const at = s.frames.findIndex((f) => minOf(f.map((centre) => centre.y)) < LANDS)
  return at < 0 ? s.frames.length - 1 : at
}
/** How far its trunk — from its pelvis to its chest, rank `chest` — tilts from upright in frame `f`,
 *  rad. */
const tiltIn = (f: readonly Vector3[], chest: number) => angleOf(f[chest].clone().sub(f[0]), UP)
/** How far its trunk tilts from upright as it comes down, rad. */
export const tiltsLanding: Measure = {
  what: 'its trunk tilts as it lands',
  of: (s) => tiltIn(s.frames[landing(s)], rankOf(s.ragdoll, 'chest')),
}
/** The most its trunk tilts from upright over the showing, rad: a body that keeps upright, little. */
export const tilts: Measure = {
  what: 'its trunk tilts at most',
  of(s) {
    const chest = rankOf(s.ragdoll, 'chest')
    return maxOf(s.frames.map((f) => tiltIn(f, chest)))
  },
}
/** The fastest its head moves within `LANDS` of the ground — as it strikes it —, m/s; 0 if it never
 *  comes there. */
export const headStrikes: Measure = {
  what: 'its head strikes the ground',
  of(s) {
    const k = rankOf(s.ragdoll, 'head')
    let most = 0
    for (let f = 1; f < s.frames.length; f++) {
      const [now, before] = [s.frames[f][k], s.frames[f - 1][k]]
      if (now.y < LANDS) most = Math.max(most, now.distanceTo(before) / STEP)
    }
    return most
  },
}
/** How far across the ground its part of `role` ends from where it began, m: where it went, not
 *  how much it moved on the way. */
export const goes = (role: RagdollRole): Measure => ({
  what: `its ${role} goes across the ground`,
  of(s) {
    const k = rankOf(s.ragdoll, role)
    return flatGap(s.frames[0][k], last(s)[k])
  },
})
/** The most its part of `role`'s speed along `way` drops in a frame, m/s: what it strikes stopping
 *  it at once — a face into a wall —, where what stops it over its way, an arm giving, drops it
 *  little at a time. */
export const jolts = (role: RagdollRole, way: Way): Measure => ({
  what: `its ${role} is jolted ${way}`,
  of(s) {
    const k = rankOf(s.ragdoll, role)
    const speed = (f: number) => along(s.frames[f][k].clone().sub(s.frames[f - 1][k]), way) / STEP
    let most = 0
    for (let f = 2; f < s.frames.length; f++) most = Math.max(most, speed(f - 1) - speed(f))
    return most
  },
})
/** `by` read on the first other body its row's scene holds (`'character'`, `otherSeen`), from where
 *  it was staged to where it ends: a measure of a showing's end and start alone. */
export const theirs = (by: Measure): Measure => ({
  what: `the other body: ${by.what}`,
  of: (s) => by.of(otherSeen(s.ragdoll)),
})

/** A row's proof: `by` is `least` greater shown — with the params `shown` — than `plain` (left
 *  alone unless params are given; the row `beside` shown with them, when given), `first` done to
 *  the body before either, both staged `on` a body and a scene of their own when given — what its
 *  law needs to show (`Showing`). A row that does something to the body (`stimulus`) is never
 *  measured beside a body left alone: `plain` gives the same to the body it is measured beside. */
interface Proof {
  readonly by: Measure
  readonly least: number
  readonly shown?: RagdollPerformParams
  readonly plain?: RagdollPerformParams
  readonly beside?: RagdollBehaviourId
  readonly first?: Hook
  readonly on?: Omit<Showing, 'lines'>
}
export const proof = (
  by: Measure,
  least: number,
  more: Omit<Proof, 'by' | 'least'> = {},
): Proof => ({ by, least, ...more })
/** A family's proofs, by the id of the row each proves. */
export type Proofs = Readonly<Record<string, Proof>>
/** A proof's plain body: the same showing, its act or its reflex at no weight — as if asked
 *  nothing. */
export const UNASKED = { plain: { weight: 0 } }

/** Whether `proof` shows its row as the row says — its params its defaults, nothing done to the
 *  body first, its own body and scene —: what the catalogue's runner checks, it checks in its
 *  place. */
export const showsRow = (proof: Proof) => !proof.shown && !proof.first && !proof.on

/** Whether `told` holds `events` in their order, others between. */
export function inOrder(told: readonly string[], events: readonly string[]) {
  let from = 0
  for (const event of events) {
    const at = told.indexOf(event, from)
    if (at < 0) return false
    from = at + 1
  }
  return true
}

/** One test for each proof of `proofs`: its row shown — a row shown as it says (`showsRow`) checked
 *  for its events told in order and its end reached —, then the body it is measured beside. */
export function prove(proofs: Proofs) {
  for (const [id, p] of Object.entries(proofs)) {
    const { by, least, shown = {}, plain = null, beside = id, first, on } = p
    const row = ragdollBehaviour(id)
    const want = { ...on, lines: by.lines }
    test(`${id}: ${by.what}, ${least} more than ${beside !== id ? beside : plain ? 'with other params' : 'left alone'}`, async (t) => {
      assert.ok(plain || row.stimulus.kind === 'none', `${id}: measured beside a body left alone`)
      const s = await seen(id, shown, first, want)
      if (showsRow(p)) {
        const told = s.told.join(', ') || 'nothing'
        assert.ok(inOrder(s.told, row.events), `it told ${told}, not ${row.events.join(', ')}`)
        assert.ok(s.ragdoll.is(row.ends), `it is not ${row.ends} (told ${told})`)
      }
      const got = by.of(s) - by.of(await seen(beside, plain, first, want))
      t.diagnostic(`${id}: ${by.what} ${n(got)}`)
      assert.ok(got >= least, `${by.what}: ${n(got)} more, ${least} asked`)
    })
  }
}
