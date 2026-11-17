import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_PROPORTIONS } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { FOOTED, withFeet } from './ragdollFeet.fixture.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { createFrames } from './ragdollFrames.ts'
import { scaledRigOf } from './ragdollMake.ts'
import { measureBody } from './ragdollMeasures.ts'

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, not ${expected}`)

/** A capsule turned so its axis runs along x (-90° about z), and along z (90° about x). */
const ALONG_X = [0, 0, -Math.SQRT1_2, Math.SQRT1_2],
  ALONG_Z = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]

/** A body at rest, by part: its role, parent, frame's place (unturned), capsule centre, radius,
 *  half height and turn — a pelvis, one leg down to its foot, one arm out to its hand, a head. */
const BODY: [RagdollRole, number, number[], number[], number, number, number[]?][] = [
  ['pelvis', -1, [0, 1, 0], [0, 0, 0], 0.1, 0],
  ['thigh', 0, [0.1, 0.95, 0], [0, -0.2, 0], 0.06, 0.14],
  ['calf', 1, [0.1, 0.5, 0], [0, -0.2, 0], 0.05, 0.15],
  ['foot', 2, [0.1, 0.08, 0], [0, -0.03, 0.05], 0.05, 0.05, ALONG_Z],
  ['head', 0, [0, 1.6, 0], [0, 0.1, 0], 0.1, 0],
  ['upperArm', 0, [0.2, 1.45, 0], [0, 0, 0], 0.04, 0],
  ['lowerArm', 5, [0.5, 1.45, 0], [0, 0, 0], 0.04, 0],
  ['hand', 6, [0.75, 1.45, 0], [0.05, 0, 0], 0.03, 0.04, ALONG_X],
]

/** `BODY` without the parts of `left`, as `measureBody` reads it, at `scale`. */
function body(scale = 1, left: readonly RagdollRole[] = []) {
  const kept = BODY.filter(([role]) => !left.includes(role))
  /** A part's rank among the kept ones, by its row of `BODY`. */
  const rank = (row: number) => kept.indexOf(BODY[row])
  const { at } = createFrames(kept.length)
  const parts = kept.map(([role, above, place, center, radius, halfHeight, rotation], k) => {
    at[k].p.set(place.map((v) => v * scale))
    const parent = above < 0 ? -1 : rank(above)
    return {
      ...{ bone: k, parent, role, side: 0, center, radius, halfHeight, mass: 1 },
      rotation: rotation ?? [0, 0, 0, 1],
      joint: { position: [0, 0, 0] },
    } as unknown as RagdollPart
  })
  return { parts, rest: at, scale, up: [0, 1, 0] }
}

test("a body's measures: a leg down its joints to the sole, an arm to the hand's tip, its height", () => {
  const { height, leg, arm } = measureBody(body())
  // The head's top 1.8 above the foot's sole, at 0.
  near(height, 1.8, 'height')
  // Hip to knee 0.45, knee to ankle 0.42, ankle 0.08 above the sole.
  near(leg, 0.95, 'leg')
  // Shoulder to elbow 0.3, elbow to wrist 0.25, the hand's far cap 0.09 out and its radius 0.03.
  near(arm, 0.67, 'arm')
  const twice = measureBody(body(2))
  near(twice.height, 3.6, 'twice the height at scale 2')
  near(twice.leg, 1.9, 'twice the leg')
})

test('a leg with no foot ends at its calf’s sole, an arm with no hand at its forearm’s tip', () => {
  const footless = measureBody(body(1, ['foot', 'hand']))
  // The calf's lowest point, 0.1, is the body's lowest.
  near(footless.height, 1.7, 'height')
  // Hip to knee 0.45, the knee 0.5 up, the calf's capsule down to 0.1.
  near(footless.leg, 0.85, 'leg')
  // Shoulder to elbow 0.3, the forearm a sphere of 0.04 at its elbow.
  near(footless.arm, 0.34, 'arm')
})

test('a body lacking a limb is given a share of its height, and one with no head its capsules', () => {
  const limbless = measureBody(body(1, ['calf', 'foot', 'lowerArm', 'hand']))
  // The thigh's lowest point, 0.55, is the body's lowest.
  near(limbless.height, 1.25, 'height')
  near(limbless.leg, RAGDOLL_PROPORTIONS.leg * 1.25, 'a thigh alone: a share of the height')
  near(limbless.arm, RAGDOLL_PROPORTIONS.arm * 1.25, 'an upper arm alone: a share of the height')
  // No head: as tall as the upper arm's sphere, 1.49.
  near(measureBody(body(1, ['head'])).height, 1.49, 'headless')
})

test("the fixture's humanoid is measured where it stands, at its root's scale, each make", () => {
  const page = ragdollPage()
  const { model, ragdoll } = page.place()
  // Its head's sphere tops at 1.85, its calves' capsules end 0.05 above its root.
  near(ragdoll.measures.height, 1.8, 'height')
  // No foot: two bones of 0.45 from the hip, less the 0.05 its calf ends above the root's place
  // under it. No hand: bones of 0.28 and 0.25 from the shoulder.
  near(ragdoll.measures.leg, 0.9, 'to its calf’s sole')
  near(ragdoll.measures.arm, 0.53, 'to its forearm’s tip')
  model.scale.set(2, 2, 2)
  page.frame()
  near(ragdoll.measures.height, 3.6, 'made at scale 2')
})

test('read before its make, then its root scaled: read again before the make, it is measured at the new scale (no module)', () => {
  const { model, ragdoll } = ragdollPage().place()
  near(ragdoll.measures.height, 1.8, 'height')
  model.scale.set(2, 2, 2)
  near(ragdoll.measures.height, 3.6, 'scaled 2 before its make')
})

test('where its soles stand from its root part: under it, and their front ahead of it along its front (no module)', () => {
  const { ragdoll } = ragdollPage().place()
  // Its root's place 1 up, its calves' capsules ending 0.05 above the ground under it.
  near(ragdoll.measures.stand, 0.95, 'its root over its soles')
  // No foot: its calves' fronts, their radius ahead of its pelvis along its front (-z).
  near(ragdoll.measures.toe, 0.05, 'the front of its soles')
  // One leg and no pair of hips or shoulders: no front to reach along.
  const lone = measureBody(body())
  near(lone.stand, 1, 'its pelvis 1 over its sole')
  near(lone.toe, 0, 'no front')
})

test('the humanoid on feet is measured down to the soles of its feet, as its fixture says', () => {
  const { ragdoll, asset } = ragdollPage().place()
  ragdoll.setAsset(withFeet(asset))
  for (const what of ['height', 'leg', 'arm'] as const)
    near(ragdoll.measures[what], FOOTED[what], what)
})

test("bones under a turned root bone, as Blender's armature, rest and measure as the same figure without", () => {
  const plain = humanoid(),
    armature = humanoid([-Math.SQRT1_2, 0, 0, Math.SQRT1_2])
  const [a, b] = [plain, armature].map(({ model }) => makeRagdoll(model).measures)
  for (const what of ['height', 'leg', 'arm'] as const) near(b[what], a[what], what)
  const [restA, restB] = [plain, armature].map((figure) => scaledRigOf(figure).rig.rest)
  restA.forEach(({ p, q }, k) => {
    for (let i = 0; i < 3; i++) near(restB[k].p[i], p[i], `part ${k}'s place ${i}`)
    const dot = q.reduce((sum, v, i) => sum + v * restB[k].q[i], 0)
    near(Math.abs(dot), 1, `part ${k}'s turn`)
  })
})
