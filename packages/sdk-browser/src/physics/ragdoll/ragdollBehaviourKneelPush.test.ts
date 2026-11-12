// The ground's push on a kneeling body (`ragdollShot.cpp` pushHips, bears): its hips brought over
// its knees through a sole or a knee on the ground, each thigh turned about its knee. Realism:
// what pushes a kneeling person is the floor under the knees and feet — off the floor nothing
// pushes, and the knees, planted, do not slide.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  centreOf,
  dot,
  FRONT,
  minus,
  personJoints,
  STEP,
  tipOf,
} from './ragdollBehaviour.fixture.ts'
import { n, rankOf, setMotion } from './ragdollBehaviourBody.fixture.ts'
import { kneeHeight, kneeling } from './ragdollBehaviourKneel.fixture.ts'
import { after } from './ragdollBehaviourShot.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Every part 5 kg — the masses the module keeps, the page's centre its own —, a person's joints. */
const even = (asset: RagdollAsset): RagdollAsset => ({
  parts: personJoints(asset).parts.map((part) => ({ ...part, mass: 5 })),
})
/** The centre of `ragdoll`'s even parts now. */
const evenCentre = (ragdoll: Ragdoll) => {
  const sum = new Vector3()
  ragdoll.parts.forEach((_, k) => sum.add(centreOf(ragdoll, k)))
  return sum.multiplyScalar(1 / ragdoll.parts.length)
}

/** Frames on its knees before it is knocked up; how it is sent, m/s: aside and up, as one body. */
const KNELT = 6
const LAUNCH = [0.5, 4, 0]
/** The frame of the flight its velocity is first read at — its knees then 0.1 m off the ground —,
 *  and the seconds it is followed. */
const AIRBORNE = 3
const FLIGHT = 0.5
/** A knee this close over the ground, metres, bears on it (`KNEEL_TOUCH`). */
const TOUCH = 0.03
/** The share of its momentum across up it may lose in the air: none is pushed off nothing. */
const KEPT = 0.02

test('knocked up off its knees, nothing under it: its momentum across up kept within 2 % in the air', async () => {
  const { body, knelt } = await kneeling({ asset: even })
  assert.ok(knelt !== undefined, 'it never knelt')
  const { ragdoll } = body
  ragdoll.damping = { linear: 0, angular: 0 }
  after(body, KNELT)
  setMotion(body.world, ragdoll, LAUNCH, [0, 0, 0])
  let last = evenCentre(ragdoll)
  const frames: { speed: Vector3; knee: number; kneels: boolean }[] = []
  after(body, Math.round(FLIGHT / STEP), () => {
    const c = evenCentre(ragdoll)
    frames.push({
      speed: minus(c, last).multiplyScalar(1 / STEP),
      knee: Math.min(kneeHeight(ragdoll, -1), kneeHeight(ragdoll, 1)),
      kneels: body.run.has(S.kneeling),
    })
    last = c
  })
  const first = frames[AIRBORNE - 1]
  assert.ok(first.knee > TOUCH, `its knees ${n(first.knee)} m up at frame ${AIRBORNE}`)
  const across = Math.hypot(first.speed.x, first.speed.z)
  for (const [f, frame] of frames.slice(AIRBORNE).entries()) {
    const off = Math.hypot(frame.speed.x - first.speed.x, frame.speed.z - first.speed.z)
    const told = `frame ${AIRBORNE + f + 1} of the flight: its speed across up ${n(off)} m/s off the ${n(across)} m/s it flew with`
    assert.ok(frame.kneels, `${told}; the kneel ended in the air`)
    assert.ok(off <= KEPT * across, told)
  }
})

/** How far forward a knee down may slide while the legs fold and the body lands, metres. */
const SLIDE = 0.02
/** Seconds it is followed once on its knees: the landing's settling. */
const SETTLED = 0.3

test('kneeling, a knee once down on the ground slides under 2 cm forward as the hips come over it', async () => {
  // Where each knee first came down, and how far forward it went since, by side.
  const down: (Vector3 | null)[] = [null, null]
  const slid = [0, 0]
  const forward = new Vector3(FRONT[0], FRONT[1], FRONT[2])
  const track = (ragdoll: Ragdoll) => {
    for (const [s, side] of ([-1, 1] as const).entries()) {
      const knee = tipOf(ragdoll, rankOf(ragdoll, 'thigh', side))
      if (!down[s] && kneeHeight(ragdoll, side) <= TOUCH) down[s] = knee
      const from = down[s]
      if (from) slid[s] = Math.max(slid[s], dot(minus(knee, from), forward))
    }
  }
  const { body, knelt } = await kneeling({ each: track })
  assert.ok(knelt !== undefined, 'it never knelt')
  after(body, Math.round(SETTLED / STEP), () => track(body.ragdoll))
  assert.ok(down[0] && down[1], 'a knee never came down')
  for (const s of [0, 1])
    assert.ok(slid[s] <= SLIDE, `its ${s ? 'right' : 'left'} knee slid ${n(slid[s])} m forward`)
})
