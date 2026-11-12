// Look (`lookAt`, RAGDOLL_TARGET look; `ragdollReflexes.h` law 10, `ragdollLook.cpp`): standing,
// the head turns to a point at a head's speed as a neck turns it — aside, then up or down —, no
// further than a neck turns, falling too, and comes back when let go. Realism: a person turns the
// head to a call aside or above in a fraction of a second, steadily, never past what a neck allows
// — the rest is the eyes' and the trunk's —, to a call behind turns it aside, never throws it back,
// and keeps standing still while looking.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  dot,
  FRONT,
  made,
  minus,
  personJoints,
  STEP,
  turnAbout,
  watch,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, faceOf, n, rankOf, tuned, wayTo } from './ragdollBehaviourBody.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** How far the points are from the eyes, m. */
const FAR = 3
/** Seconds it looks, then seconds after it is let go. */
const LOOK = 3
const BACK = 1
/** Frames it stands before it is asked to look. */
const SETTLE = 30

/**
 * The humanoid standing, balance on, looking `LOOK` s at the point `FAR` along `way` from its
 * eyes — along `then` from half way on, when given —, then let go `BACK` s: frame by frame its
 * face's angle to the point and to the face it had before, its face's turn from its chest's front,
 * aside about the chest's up (signed, to its right) and up from across it, the face's angular
 * speed, rad/s, and its pelvis's distance from where it stood; its status bits' rises; the frame it
 * was let go; the angle to the point it started from.
 */
async function looking(way: Vector3, then?: Vector3) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(SETTLE)
  const head = rankOf(ragdoll, 'head'),
    chest = rankOf(ragdoll, 'chest')
  const eye = centreOf(ragdoll, head)
  const point = eye.clone().add(way.clone().multiplyScalar(FAR))
  const rest = faceOf(ragdoll),
    stood = ragdoll.parts[0].position.clone()
  const start = angleOf(rest, way)
  ragdoll.lookAt(point)
  let before = rest
  const frames: {
    toPoint: number
    toRest: number
    fromChest: number
    aside: number
    up: number
    speed: number
    drift: number
  }[] = []
  const sample = () => {
    const face = faceOf(ragdoll)
    const [front, up] = [wayOf(ragdoll, chest, FRONT), wayOf(ragdoll, chest, [0, 1, 0])]
    frames.push({
      toPoint: angleOf(face, minus(point, centreOf(ragdoll, head))),
      toRest: angleOf(face, rest),
      fromChest: angleOf(face, front),
      aside: -turnAbout(front, face, up),
      up: Math.asin(Math.min(1, Math.max(-1, dot(face, up)))),
      speed: angleOf(face, before) / STEP,
      drift: ragdoll.parts[0].position.distanceTo(stood),
    })
    before = face
  }
  run.run(Math.round(LOOK / STEP), () => {
    sample()
    if (then && frames.length === Math.round(LOOK / 2 / STEP))
      ragdoll.lookAt(point.copy(eye).add(then.clone().multiplyScalar(FAR)))
  })
  const release = frames.length
  ragdoll.lookAt(null)
  run.run(Math.round(BACK / STEP), sample)
  return { frames, release, run, start }
}

/** The first frame from `from` where `ok` holds and keeps holding up to `to`; -1 for none. */
function settledFrom(ok: (f: number) => boolean, from: number, to: number) {
  let first = -1
  for (let f = from; f < to; f++) first = ok(f) ? (first < 0 ? f : first) : -1
  return first
}

const SPEED = tuned('look.speed')

for (const [name, aside, up] of [
  ['30° aside', Math.PI / 6, 0],
  ['60° aside', Math.PI / 3, 0],
  ['45° up', 0, Math.PI / 4],
] as const)
  test(`a point ${name} at eye height: the head turns to it at most at look.speed, steadily, within 5° by 0.6 s + angle / speed`, async () => {
    const { frames, release, start: angle } = await looking(wayTo(aside, up))
    const look = frames.slice(0, release)
    const fastest = look.reduce((m, frame) => Math.max(m, frame.speed), 0)
    assert.ok(
      fastest <= 1.1 * SPEED,
      `its face turned at ${n(fastest)} rad/s at most, ${SPEED} asked`,
    )
    const half = look.findIndex((frame) => frame.toPoint <= angle / 2)
    const mid = look.slice(Math.max(0, half - 1), half + 2)
    const midSpeed = mid.reduce((sum, frame) => sum + frame.speed, 0) / Math.max(1, mid.length)
    assert.ok(
      half >= 0 && midSpeed >= 0.5 * SPEED,
      `half way (${at(half)}) its face turned at ${n(midSpeed)} rad/s, at least ${n(0.5 * SPEED)} asked`,
    )
    const by = Math.round((0.6 + angle / SPEED) / STEP)
    const near = 5 * DEG
    const there = settledFrom((f) => look[f].toPoint <= near, 0, release)
    assert.ok(
      there >= 0 && there <= by,
      `within 5° of the point from ${at(there)} (by ${at(by)} asked; ${deg(look[by - 1].toPoint)} off then, ${deg(look[release - 1].toPoint)} at the end)`,
    )
  })

test('a point behind it (150°): the head stops at look.most from its chest and holds it still', async () => {
  const { frames, release } = await looking(wayTo((5 * Math.PI) / 6, 0))
  const most = tuned('look.most')
  const last = frames.slice(release - Math.round(1 / STEP), release)
  for (const frame of last)
    assert.ok(
      Math.abs(frame.fromChest - most) <= 0.1,
      `its face ${n(frame.fromChest)} rad from its chest's front, ${most} ±0.1 asked`,
    )
  const tremor = last.reduce((m, frame) => Math.max(m, frame.speed), 0)
  assert.ok(tremor < 0.2, `settled, its face still turned at ${n(tremor)} rad/s`)
})

test('let go, the head is back on the animation within 5° in 0.6 s', async () => {
  const { frames, release } = await looking(wayTo(Math.PI / 3, 0))
  const by = release + Math.round(0.6 / STEP)
  const near = 5 * DEG
  const back = settledFrom((f) => frames[f].toRest <= near, release, frames.length)
  assert.ok(
    back >= 0 && back <= by,
    `within 5° of its face before the look from ${at(back - release)} after the release (0.6 s asked; ${deg(frames[by].toRest)} off then)`,
  )
})

test('looking aside 3 s, it stands as it stood: no stumble, its pelvis within 2 cm', async () => {
  for (const aside of [Math.PI / 3, (5 * Math.PI) / 6]) {
    const { frames, release, run } = await looking(wayTo(aside, 0))
    const drift = frames.slice(0, release).reduce((m, frame) => Math.max(m, frame.drift), 0)
    const stumbled = run.rose.get(S.stumbling)
    assert.ok(
      stumbled === undefined || stumbled - SETTLE > release,
      `${deg(aside)} aside: it stumbled ${at(stumbled === undefined ? stumbled : stumbled - SETTLE)} after it began to look (pelvis moved ${n(drift)} m)`,
    )
    assert.ok(drift <= 0.02, `${deg(aside)} aside: its pelvis moved ${n(drift)} m`)
  }
})

/** A point behind it and above: 175° to its right, then 175° to its left, 15° up. */
const BEHIND = 175 * DEG
const ABOVE = 15 * DEG

test('a point behind it, 15° up, crossing from its right to its left: the head turned aside as far as a neck turns it, raised as the point is, never thrown back, keeping its side', async () => {
  const { frames, release } = await looking(wayTo(BEHIND, ABOVE), wayTo(-BEHIND, ABOVE))
  const [widest, half] = [tuned('look.most'), Math.round(LOOK / 2 / STEP)]
  const raised = frames.slice(0, release).reduce((m, frame) => Math.max(m, Math.abs(frame.up)), 0)
  assert.ok(raised <= ABOVE + 0.05, `its face ${deg(raised)} up or down at most, the point 15° up`)
  for (const frame of [...frames.slice(half - 30, half), ...frames.slice(release - 60, release)])
    assert.ok(
      frame.aside >= 0.9 * widest,
      `its face ${n(frame.aside)} rad to its right, ${n(0.9 * widest)} at least asked`,
    )
  const fastest = frames.slice(0, release).reduce((m, frame) => Math.max(m, frame.speed), 0)
  assert.ok(fastest <= 1.1 * SPEED, `its face turned at ${n(fastest)} rad/s, ${SPEED} asked`)
})

/** Its soles' height, m: some 3 s of fall above the ground; seconds it falls looking. */
const ALOFT = 50
const FALLING = 2.5
/** The humanoid with a person's joints, its chest a neck — the head hangs from it, it from the
 *  spine, turning a radian either way about it —: the humanoid has no neck bone. */
const necked = (asset: RagdollAsset): RagdollAsset => ({
  parts: personJoints(asset).parts.map((part) =>
    part.role !== 'chest'
      ? part
      : { ...part, role: 'neck' as const, joint: { ...part.joint, twistMin: -1, twistMax: 1 } },
  ),
})

test('falling, a body with a neck looking 1.5 rad aside: its face turns from its trunk as far as look.most, no further', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, ALOFT, 0], { asset: necked })
  ragdoll.reflexes = { ...NO_REFLEXES, balance: 1 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  const [head, spine] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'spine')]
  let [least, most, frame] = [Infinity, 0, 0]
  run.run(Math.round(FALLING / STEP), () => {
    ragdoll.lookAt(centreOf(ragdoll, head).add(wayTo(1.5, 0).multiplyScalar(FAR)))
    if (++frame * STEP < FALLING - 1) return
    const turned = angleOf(faceOf(ragdoll), wayOf(ragdoll, spine, FRONT))
    ;[least, most] = [Math.min(least, turned), Math.max(most, turned)]
  })
  assert.ok(run.rose.has(S.lost), 'it fell: its balance was lost in the air')
  const widest = tuned('look.most')
  assert.ok(
    least >= 0.7 * widest && most <= widest + 0.1,
    `its last second: its face ${n(least)} to ${n(most)} rad off its trunk, ${widest} asked`,
  )
})
