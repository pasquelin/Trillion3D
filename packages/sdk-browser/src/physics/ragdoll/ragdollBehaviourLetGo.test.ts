// The legs a standing body lets go of and plants again (`ragdollReflexes.h` law 1,
// `ragdollBalance.cpp` feetDown, aimLegs, anchorLegs; `ragdollStep.cpp` swingStep): a leg let go of
// leaves from where it stands, carried with the body, and comes to hang under it; a foot stopped
// short of its step is set down where it stopped; a sole whose ground goes for an instant keeps
// its plant. Realism: a person blown off their feet takes their legs along, neither held back nor
// whipped after; a foot stubbed against a kerb's face stays against it, never flicked back; a
// plank that gives for a hundredth of a second unplants no foot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  FRONT,
  lowestOf,
  made,
  personJoints,
  STEP,
  tipOf,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { at, n, rankOf, reader, setMotion } from './ragdollBehaviourBody.fixture.ts'
import { flatGap, solesHeight, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Frames it settles before anything is asked of it; frames watched after a shove. */
const SETTLE = 30
const WATCHED = 60

/** The humanoid on its calves' ends with its soles `at` in a world `scene` builds first, active,
 *  its get-up off, settled `SETTLE` frames. */
async function standing(at: readonly number[], scene?: (world: World) => void) {
  const world = await ragdollWorld()
  scene?.(world)
  const { ragdoll, id } = made(world, at, { asset: personJoints })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SETTLE)
  return { world, ragdoll, run }
}

/** Its calves' ranks, left then right: their tips are its ankles. */
const calvesOf = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => rankOf(ragdoll, 'calf', side))

/** How fast a point went forward (`FRONT`, -z) from `was` to `now` over a frame, m/s. */
const forward = (now: Readonly<Vector3>, was: Readonly<Vector3>) => -(now.z - was.z) / STEP

/** A blast's throw, m/s: up 7 — its soles some 7 cm up after a frame, past the 6 cm a hop keeps
 *  its plants within (`HOP_LIFT`): its legs are let go of at the next — and forward 1.5: its
 *  capture point 0.5 m ahead, within a step's 0.72 m, as the throw's first frame finds its soles
 *  still down (thrown past any step, it falls from that frame, its legs never let go of by its
 *  balance); some 1 m/s left once the stance's holds have had their frame, the least its pelvis
 *  keeps. The frames watched from the throw, before no sole down for 0.15 s loses its balance, its
 *  legs let go of from the second; how much slower and how much faster than its pelvis an ankle may
 *  then go forward, m/s. A leg's goal left where it stood in the world brakes its ankle toward rest
 *  — the pelvis's whole speed behind it —, then brings it under the body in 0.1 s, whipped past the
 *  pelvis; carried with the body from where it stands, it goes as the pelvis does, its way to hang
 *  a few centimetres: some 3.5 cm over the 0.1 s it comes to hang in (`HANG_TIME`), 0.35 m/s, half
 *  as fast again at its fastest — half the pelvis's speed, where braked it would lose it all. */
const THROW = [0, 7, -1.5]
const FLIGHT = 9
const LET_GO = 2
const BEHIND = 0.5
const AHEAD = 0.8
const THROWN = 0.5

test('blown off its feet, its legs go with it: no ankle falls behind its pelvis, nor whips past it', async () => {
  const { world, ragdoll, run } = await standing([0, 0, 0])
  const legs = calvesOf(ragdoll)
  let pelvis = ragdoll.parts[0].position.clone(),
    ankles = legs.map((k) => tipOf(ragdoll, k)),
    speed = 0,
    behind = -Infinity,
    ahead = -Infinity,
    read = 0
  setMotion(world, ragdoll, THROW, [0, 0, 0])
  run.run(FLIGHT, (frame) => {
    const now = legs.map((k) => tipOf(ragdoll, k))
    speed = forward(ragdoll.parts[0].position, pelvis)
    if (frame - SETTLE >= LET_GO && !run.rose.has(S.lost)) {
      read++
      now.forEach((ankle, s) => {
        const gap = forward(ankle, ankles[s]) - speed
        behind = Math.max(behind, -gap)
        ahead = Math.max(ahead, gap)
      })
    }
    pelvis = ragdoll.parts[0].position.clone()
    ankles = now
  })
  const up = minOf(legs.map((k) => lowestOf(ragdoll, k)))
  const told = `over ${read} frames its ankles went forward up to ${n(behind)} m/s slower and ${n(ahead)} m/s faster than its pelvis, its pelvis at ${n(speed)} m/s at the end, its soles ${n(up)} m up; lost ${at(run.rose.get(S.lost))}`
  assert.ok(
    read === FLIGHT - LET_GO + 1 && speed >= THROWN && up >= 0.1,
    `it was thrown off its feet: ${told}`,
  )
  assert.ok(behind <= BEHIND, `no ankle held back: ${told}`)
  assert.ok(ahead <= AHEAD, `no ankle whipped after it: ${told}`)
})

/** A face too high to step on, m, 0.2 m ahead of its ankles (z), and the shove that steps it there,
 *  N·s: its step is stopped some 3 cm short of its landing. How fast its stopped ankle may move
 *  back from the face, m/s: planted where it stopped, its aims move back those 3 cm in a frame,
 *  which its hold follows at 22 times that (`ragdollDrive.cpp` holdBody), some 0.7 m/s; set down
 *  where it stands, it rests there, its bounce off the face a tenth or so. */
const FACE_HIGH = 0.6
const FACE = -0.2
const STUB = 35
const BOUNCE = 0.3

test('its step stopped by a face, its foot is set down where it stopped: never kicked back from it', async () => {
  const face = (world: World) =>
    void block(world, [2, FACE_HIGH, 0.4], [0, FACE_HIGH / 2, FACE - 0.2])
  const { ragdoll, run } = await standing([0, 0, 0], face)
  const legs = calvesOf(ragdoll)
  const feet = stepsOf(ragdoll, solesHeight(ragdoll))
  // Index i: i frames after the shove.
  const ankles = [legs.map((k) => tipOf(ragdoll, k))]
  shove(ragdoll, FRONT, STUB)
  run.run(WATCHED, (frame) => {
    feet.read(frame - SETTLE)
    ankles.push(legs.map((k) => tipOf(ragdoll, k)))
  })
  const began = run.rose.get(S.stumbling),
    lost = run.rose.get(S.lost)
  const [first] = feet.steps
  assert.ok(began !== undefined && first, `it stepped (${at(began)})`)
  const s = feet.soles.indexOf(first.sole)
  const end = lost === undefined ? WATCHED : lost - SETTLE - 1
  let back = 0,
    when = 0
  for (let i = Math.max(began - SETTLE, 1); i <= end; i++) {
    const speed = -forward(ankles[i][s], ankles[i - 1][s])
    if (speed <= back) continue
    back = speed
    when = i
  }
  const reached = minOf(ankles.map((frame) => frame[s].z))
  const told = `its stepping ankle reached z ${n(reached)} (the face at ${FACE}) and went back from it at ${n(back)} m/s at most, ${at(when)} after the shove (step up ${at(first.up)}, down ${at(first.down)}; lost ${at(lost)})`
  assert.ok(back <= BOUNCE, told)
})

/** Two planks 2 m up, one under each foot, from behind it to 1 m ahead; the shove that steps it,
 *  N·s; the frames into its step at which the plank under the foot it stands on is taken away,
 *  and for how many: fewer than the 0.05 s a hop keeps its plants for (`HOP_TIME`). The frames
 *  watched from then, and how far that foot may move across over them, m: planted, a few
 *  millimetres; let go of at once, it would set off toward its hanging place under the hips,
 *  some 15 cm ahead by then, and be planted again where it got to — a centimetre on. */
const TOP = 2
const PLANK = [0.39, TOP, 1.4]
const GAP_PUSH = 45
const GONE_AFTER = 12
const GONE = 2
const AFTER = 5
const KEPT = 0.005

test('the plank under the foot it stands on gone for two frames of a step, that foot stays planted: it does not slide', async () => {
  const lay = (world: World, side: number) =>
    block(world, PLANK, [side * (PLANK[0] / 2 + 0.01), TOP / 2, PLANK[2] / 2 - 1])
  const planks: Mesh[] = []
  const { world, ragdoll, run } = await standing([0, TOP, 0], (w) =>
    planks.push(lay(w, -1), lay(w, 1)),
  )
  const legs = calvesOf(ragdoll)
  const feet = stepsOf(ragdoll, solesHeight(ragdoll))
  const ankles = [legs.map((k) => tipOf(ragdoll, k))]
  let gone = -1,
    s = -1
  shove(ragdoll, FRONT, GAP_PUSH)
  run.run(WATCHED, (frame) => {
    feet.read(frame - SETTLE)
    ankles.push(legs.map((k) => tipOf(ragdoll, k)))
    const began = run.rose.get(S.stumbling)
    if (began === undefined || !feet.steps.length) return
    if (frame === began + GONE_AFTER) {
      s = 1 - feet.soles.indexOf(feet.steps[0].sole)
      world.scene.remove(planks[s])
      world.touch()
      gone = frame - SETTLE
    } else if (gone >= 0 && frame - SETTLE === gone + GONE) {
      planks[s] = lay(world, s ? 1 : -1)
      world.touch()
    }
  })
  const lost = run.rose.get(S.lost)
  assert.ok(
    gone >= 0,
    `its plank was taken away mid-step (stumbled ${at(run.rose.get(S.stumbling))})`,
  )
  // From where it stood as its plank went to `AFTER` frames after it came back, its step still on
  // its way: landed, the foot it stood on may step in turn — a step is no slide.
  const landed = feet.steps[0].down ?? WATCHED
  const end = Math.min(gone + GONE + AFTER, landed)
  const watched = ankles.slice(gone, end + 1).map((frame) => frame[s])
  const slid = maxOf(watched.map((ankle) => flatGap(ankle, watched[0])))
  const told = `its plank gone ${at(gone)} after the shove for ${GONE} frames: the foot it stood on moved ${n(slid, 4)} m across by ${at(end)}, its step landed ${at(landed)} (lost ${at(lost)})`
  assert.ok(end > gone + GONE, `its plank came back before its step landed: ${told}`)
  assert.ok(
    lost === undefined || lost - SETTLE > gone + GONE + AFTER,
    `it kept its balance: ${told}`,
  )
  assert.ok(slid <= KEPT, told)
})
