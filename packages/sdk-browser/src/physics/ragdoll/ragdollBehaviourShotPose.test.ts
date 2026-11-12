// A shot's poses (`ragdollReflexes.h` law 11, `ragdollShot.cpp`): doubling over a hit in the
// belly, dropping to the knees before falling, a hand pressed on the wound (the head's look:
// `ragdollBehaviourShotStance.test.ts`). Realism: a person shot in the belly folds over and
// straightens; shot and failing, sinks to the knees, kneels a moment upright, then falls on;
// presses a hand on the wound for seconds — all on their feet.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  angleOf,
  centreOf,
  minus,
  pointOf,
  STEP,
  tipOf,
  turnAbout,
  UP,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import {
  after,
  BULLET,
  DEFAULT_REACTIONS,
  fire,
  shotBody,
  type ShotBody,
} from './ragdollBehaviourShot.fixture.ts'

const REACTION = tuned('body.reaction')
/** A bullet from in front, and from behind. */
const FROM_FRONT = [0, 0, BULLET]
const FROM_BEHIND = [0, 0, -BULLET]
/** The trunk's bend forward: its chest's up turned toward its front, about its left. */
const bendOf = (body: ShotBody) =>
  turnAbout(
    UP,
    wayOf(body.ragdoll, rankOf(body.ragdoll, 'chest'), [0, 1, 0]),
    new Vector3(-1, 0, 0),
  )
/** `body`'s status frames counted from the shot: the reader's less the frames before it. */
const since = (body: ShotBody, frame: number | undefined, shot: number) =>
  frame === undefined ? undefined : frame - shot

/** Shot from `impulse`'s way on part `role` at `local` with `reactions`, run `seconds`: frame by
 *  frame its trunk's bend and its pelvis's height; the reader's frame at the shot and its pelvis's
 *  height before it. */
async function bent(
  role: 'pelvis' | 'spine' | 'chest',
  local: readonly number[],
  impulse: readonly number[],
  reactions: object,
  seconds = 3,
) {
  const body = await shotBody()
  const [shot, stood] = [body.run.frame, body.ragdoll.parts[0].position.y]
  fire(body, rankOf(body.ragdoll, role), local, impulse, reactions)
  const frames: { bend: number; pelvis: number }[] = []
  after(body, Math.round(seconds / STEP), () =>
    frames.push({ bend: bendOf(body), pelvis: body.ragdoll.parts[0].position.y }),
  )
  return { body, frames, shot, stood }
}

const SPINE_FRONT = [0, 0.1, -0.11]
const GUTS_BEND = tuned('shot.gutsBend')
const GUTS_TIME = tuned('shot.gutsTime')

test('guts: shot in the belly from in front, it doubles over shot.gutsBend within 0.35 s, sinks, straightens by shot.gutsTime + 0.5 s, on its feet', async () => {
  const { body, frames, shot, stood } = await bent('spine', SPINE_FRONT, FROM_FRONT, { guts: 1 })
  const early = frames.slice(0, Math.round(0.35 / STEP))
  const most = early.reduce((m, frame) => Math.max(m, frame.bend), -Infinity)
  assert.ok(
    most >= 0.6 * GUTS_BEND,
    `its trunk bent ${n(most)} rad within 0.35 s, ${n(0.6 * GUTS_BEND)} asked`,
  )
  const sink =
    stood -
    frames
      .slice(0, Math.round(GUTS_TIME / STEP))
      .reduce((m, frame) => Math.min(m, frame.pelvis), stood)
  assert.ok(sink >= 0.02 && sink <= 0.15, `its pelvis sank ${n(sink)} m`)
  const later = frames[Math.round((GUTS_TIME + 0.5) / STEP) - 1].bend
  assert.ok(
    Math.abs(later) <= 0.15,
    `${n(GUTS_TIME + 0.5)} s on, its trunk still ${n(later)} rad bent`,
  )
  assert.ok(
    !body.run.rose.has(S.lost),
    `its balance lost ${at(since(body, body.run.rose.get(S.lost), shot))} after the shot`,
  )
})

test('guts: shot in the back or in the chest, it does not double over: under 0.1 rad past a bare shot', async () => {
  for (const [role, local, impulse] of [
    ['spine', [0, 0.1, 0.11], FROM_BEHIND],
    ['chest', [0, 0.15, -0.13], FROM_FRONT],
  ] as const) {
    const guts = await bent(role, local, impulse, { guts: 1 }, 1)
    const bare = await bent(role, local, impulse, {}, 1)
    const most = guts.frames.reduce(
      (m, frame, f) => Math.max(m, Math.abs(frame.bend - bare.frames[f].bend)),
      0,
    )
    assert.ok(
      most < 0.1,
      `${role} from ${impulse[2] > 0 ? 'in front' : 'behind'}: bent ${n(most)} rad past the bare shot`,
    )
  }
})

/** Shot `impulse` N·s in the chest from in front with `knees`, run `seconds`: frame by frame its
 *  knees' height, its pelvis's, its shins' and trunk's tilts; its status; the reader's frame at
 *  the shot and its pelvis's standing height. */
async function kneeling(knees: number, impulse = BULLET, seconds = 5) {
  const body = await shotBody()
  const { ragdoll } = body
  const thighs = [rankOf(ragdoll, 'thigh', -1), rankOf(ragdoll, 'thigh', 1)]
  const calves = [rankOf(ragdoll, 'calf', -1), rankOf(ragdoll, 'calf', 1)]
  const [chest, stood, shot] = [
    rankOf(ragdoll, 'chest'),
    ragdoll.parts[0].position.y,
    body.run.frame,
  ]
  fire(body, chest, [0, 0.15, -0.13], [0, 0, impulse], { knees })
  const frames: { knee: number; pelvis: number; shin: number; trunk: number; fallen: boolean }[] =
    []
  after(body, Math.round(seconds / STEP), () => {
    const flat = (k: number) =>
      Math.abs(Math.PI / 2 - angleOf(minus(tipOf(ragdoll, k), ragdoll.parts[k].position), UP))
    frames.push({
      knee: thighs.reduce(
        (m, k) => Math.max(m, tipOf(ragdoll, k).y - ragdoll.asset.parts[k].radius),
        0,
      ),
      pelvis: ragdoll.parts[0].position.y / stood,
      shin: calves.reduce((m, k) => Math.max(m, flat(k)), 0),
      trunk: angleOf(minus(centreOf(ragdoll, chest), centreOf(ragdoll, 0)), UP),
      fallen: body.run.has(S.fallen),
    })
  })
  const rose = (bit: number) => since(body, body.run.rose.get(bit), shot)
  return { body, frames, rose, fell: (bit: number) => since(body, body.run.fell.get(bit), shot) }
}

test('knees: shot in the chest, it stands shot.kneesAfter, sinks to its knees, kneels upright, then falls on', async () => {
  const { frames, rose, fell } = await kneeling(1)
  const [lost, knelt] = [rose(S.lost), rose(S.kneeling)]
  const kneesAfter = tuned('shot.kneesAfter')
  assert.ok(
    lost !== undefined && Math.abs(lost * STEP - kneesAfter) <= 0.1,
    `its knees gave at ${at(lost)}, ${kneesAfter} ±0.1 s asked`,
  )
  assert.ok(
    knelt !== undefined && (knelt - lost) * STEP <= 0.9,
    `on its knees ${at(knelt)} (its knees gave at ${at(lost)})`,
  )
  const hold = Math.round((0.7 * tuned('shot.kneelTime')) / STEP)
  for (const [f, frame] of frames.slice(knelt - 1, knelt - 1 + hold).entries()) {
    const told = `${at(f)} on its knees: a knee ${n(frame.knee)} m up, its pelvis at ${n(frame.pelvis)} of its height, a shin ${deg(frame.shin)} off flat, its trunk ${deg(frame.trunk)} off upright`
    assert.ok(frame.knee <= 0.03 && frame.pelvis >= 0.35 && frame.pelvis <= 0.65, told)
    assert.ok(frame.shin <= 25 * DEG && frame.trunk <= 25 * DEG && !frame.fallen, told)
  }
  assert.ok(
    fell(S.kneeling) !== undefined && rose(S.fallen) !== undefined,
    `it fell on: kneeling till ${at(fell(S.kneeling))}, fallen at ${at(rose(S.fallen))}`,
  )
  const end = frames[frames.length - 1].pelvis
  assert.ok(end < 0.35, `it ends lying, its pelvis at ${n(end)} of its height`)
})

test('knees 0: the same shot never drops it to its knees, and it stands 3 s', async () => {
  const { rose } = await kneeling(0, BULLET, 3)
  assert.ok(rose(S.kneeling) === undefined, `on its knees at ${at(rose(S.kneeling))}`)
  assert.ok(rose(S.lost) === undefined, `its balance lost at ${at(rose(S.lost))}`)
})

test('knees: a 90 N·s blow throws it back — kneeling or not, it ends lying', async () => {
  const { frames } = await kneeling(1, 90, 3)
  const end = frames[frames.length - 1].pelvis
  assert.ok(end < 0.35, `its pelvis at ${n(end)} of its height`)
})

/** Shot from in front on part `role` (`side`) at `local` with no reaction but `arms`: frame by
 *  frame each forearm's tip's distance from the wound, and from its place in the chest's frame. */
async function woundHeld(
  role: 'chest' | 'spine' | 'upperArm',
  local: readonly number[],
  arms: 'wound' | 'none',
  reactions: object = {},
) {
  const body = await shotBody()
  const { ragdoll } = body
  const k = role === 'upperArm' ? rankOf(ragdoll, role, 1) : rankOf(ragdoll, role)
  const [chest, shot] = [rankOf(ragdoll, 'chest'), body.run.frame]
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const inChest = () =>
    lowers.map((h) =>
      minus(tipOf(ragdoll, h), ragdoll.parts[chest].position).applyQuaternion(
        ragdoll.parts[chest].quaternion.clone().invert(),
      ),
    )
  const rest = inChest()
  fire(body, k, local, FROM_FRONT, reactions, arms)
  const frames: { gap: number[]; off: number[] }[] = []
  after(body, Math.round((REACTION + tuned('shot.holdWound') + 1) / STEP), () => {
    const wound = pointOf(ragdoll, k, local)
    frames.push({
      gap: lowers.map((h) => tipOf(ragdoll, h).distanceTo(wound)),
      off: inChest().map((v, s) => v.distanceTo(rest[s])),
    })
  })
  return { body, frames, shot }
}

const ON_WOUND = Math.round((REACTION + 0.6) / STEP) - 1

test("arms 'wound': the hand of its side presses the chest's wound 0.6 s after body.reaction and leaves after shot.holdWound, on its feet", async () => {
  const { body, frames, shot } = await woundHeld('chest', [0.08, 0.15, -0.1], 'wound')
  assert.ok(
    frames[ON_WOUND].gap[1] <= 0.08,
    `its right hand ${n(frames[ON_WOUND].gap[1])} m from the wound`,
  )
  const left = frames[Math.round((REACTION + tuned('shot.holdWound') + 0.8) / STEP)].gap[1]
  assert.ok(left > 0.15, `after shot.holdWound its right hand still ${n(left)} m from the wound`)
  assert.ok(
    !body.run.rose.has(S.lost),
    `its balance lost ${at(since(body, body.run.rose.get(S.lost), shot))} after the shot`,
  )
})

test("arms 'wound': a hit on the right arm takes the left hand; one in the belly both", async () => {
  const arm = await woundHeld('upperArm', [0.07, 0, -0.05], 'wound')
  assert.ok(
    arm.frames[ON_WOUND].gap[0] <= 0.08,
    `its left hand ${n(arm.frames[ON_WOUND].gap[0])} m from the arm's wound`,
  )
  const belly = await woundHeld('spine', SPINE_FRONT, 'wound')
  const gaps = belly.frames[ON_WOUND].gap
  assert.ok(
    gaps[0] <= 0.08 && gaps[1] <= 0.08,
    `its hands ${gaps.map((g) => n(g)).join(' and ')} m from the belly's wound`,
  )
})

test("arms 'none', every other reaction at its default: the hands stay within 3 cm of the animation's", async () => {
  const { frames } = await woundHeld('chest', [0.08, 0.15, -0.1], 'none', DEFAULT_REACTIONS)
  const most = frames.reduce((m, frame) => Math.max(m, frame.off[0], frame.off[1]), 0)
  assert.ok(most <= 0.03, `a hand left its place by the chest by ${n(most)} m`)
})
