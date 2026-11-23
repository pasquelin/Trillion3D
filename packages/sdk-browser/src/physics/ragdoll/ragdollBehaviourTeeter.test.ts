// Teeter (`ragdollReflexes.h` law 7, `ragdollEdge.cpp`): a balancing body pushed toward a drop
// keeps its feet on the edge, leans back from it, arms circling, and holds on — or teeters, then
// goes over when its momentum is past what its feet and the momentum its trunk and arms take can
// catch. Realism: a person shoved at a ledge never steps into the void; a shove within what its
// build holds there is caught on the edge, a harder one is windmilled against a while, then not;
// with no teeter it simply steps off. Its tuning's `teeter.drop` decides what an edge is. The
// shoves come from its build and tuning (`ragdollEdgeWindow.fixture.ts`, its soles on the shove's
// line; `ragdollEdgePlane.fixture.ts`, to either side of it), not from a run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import {
  angleOf,
  centreOf,
  FRONT,
  HUMANOID,
  lowestOf,
  minus,
  STEP,
  tipOf,
  wayOf,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { at, n, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { edgeRunPlane } from './ragdollEdgePlane.fixture.ts'
import { edgeBody, edgeStepsOff, edgeWindow, heldShove } from './ragdollEdgeWindow.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { ledge, motionOf, solesHeight, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { massCentre, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The platform's top, m, and its edge ahead of the soles (`z`): 0.25 m in front of the ankles. */
const [TOP, EDGE] = [2, -0.25]
/** The platform `TOP` high, its edge `off` ahead of the ankles. */
const platform = (off: number) => (world: World) => void ledge(world, TOP, FRONT, off)
/** A shove past what its build holds at the edge, a share past the most it holds in the plane
 *  (`inPlane`); the least it teeters before it goes over, s — two quick steps drawn back to the
 *  edge, `STEP_SHORTEST` each at least (`ragdollStep.cpp`) —; the least its trunk bends from its
 *  pelvis then, rad: its hips spend all the momentum they take, the whole `HIP_BEND` of 0.5 rad
 *  (`ragdollBalance.cpp`). */
const HARD = 1.3
const TEETERS = 0.4
const BENT = 0.25
/** How far behind its feet's middle its centre of mass stands at least as its teeter ends, m: its
 *  lean back (`teeter.lean`, 0.11 m), held within its heels' rounding — 0.025 m — with both feet
 *  at the edge. */
const LEANT = 0.01

/**
 * The humanoid balancing on a platform `TOP` high, its edge `EDGE`, with `teeter` and `windmill`,
 * tuned by `tuning`, shoved toward the drop by what `push` gives for it as it stands, and run 3 s:
 * its status, the shove, how far an ankle that landed on the top stood past the edge at most, the
 * fastest a hand went and the most its trunk bent from its pelvis while it teetered, how far
 * behind its feet's middle its centre of mass stood as its teeter ended, and its pelvis's height.
 */
async function atEdge(
  teeter: number,
  windmill: number,
  push: (ragdoll: Ragdoll) => number,
  tuning?: RagdollTuningPatch,
) {
  const { ragdoll, run } = await standingBody({
    at: [0, TOP, 0],
    scene: platform(-EDGE),
    tuning,
    reflexes: { teeter, windmill },
  })
  const calves = [-1, 1].map((side) => ragdoll.part('calf', side as -1 | 1).index)
  const hands = [-1, 1].map((side) => ragdoll.part('lowerArm', side as -1 | 1).index)
  const trunk = (['pelvis', 'chest'] as const).map((role) => ragdoll.part(role).index)
  const masses = partMasses(ragdoll.asset),
    down = solesHeight(ragdoll) + 0.02,
    impulse = push(ragdoll)
  let [past, fastest, bent, leant] = [-Infinity, 0, 0, NaN]
  let before = hands.map((k) => tipOf(ragdoll, k))
  shove(ragdoll, FRONT, impulse)
  run.run(180, () => {
    // A step's landing: a sole down at the height it stood at while the balance holds — not a
    // foot falling past that height once it went over.
    for (const k of calves)
      if (!run.has(S.lost) && lowestOf(ragdoll, k) <= down)
        past = Math.max(past, EDGE - tipOf(ragdoll, k).z)
    const now = hands.map((k) => tipOf(ragdoll, k))
    if (run.has(S.teetering)) {
      for (const [h, tip] of now.entries())
        fastest = Math.max(fastest, minus(tip, before[h]).length() / STEP)
      const [pelvis, chest] = trunk.map((k) => wayOf(ragdoll, k, [0, 1, 0]))
      bent = Math.max(bent, angleOf(pelvis, chest))
      const middle = (centreOf(ragdoll, calves[0]).z + centreOf(ragdoll, calves[1]).z) / 2
      leant = massCentre(ragdoll, masses).z - middle
    }
    before = now
  })
  return { run, impulse, past, fastest, bent, leant, pelvis: ragdoll.parts[0].position.y }
}

/** The middle of the shoves `ragdoll` holds teetering at the edge, N·s, as its teeter and windmill. */
const held =
  (teeter = 1, windmill = 1) =>
  (ragdoll: Ragdoll) =>
    heldShove(ragdoll, -EDGE, teeter, windmill)

/** The hardest shove `ragdoll` holds teetering at the edge, N·s (`edgeWindow`), as `run` reads its
 *  laws — its soles on the shove's line by default —: one that steps its ankle past it with no
 *  teeter (`edgeStepsOff`) — a lesser one may land it whole before it. */
function hardest(ragdoll: Ragdoll, run?: Parameters<typeof edgeWindow>[2]) {
  const body = edgeBody(ragdoll)
  const [{ high }, off] = [edgeWindow(body, -EDGE, run), edgeStepsOff(body, -EDGE, run)]
  assert.ok(high !== undefined && off !== undefined && off <= high, JSON.stringify({ high, off }))
  return high
}
/** The hardest shove `ragdoll` holds teetering at the edge, its soles where they stand to either
 *  side of the shove's line (`edgeRunPlane`), N·s. */
const inPlane = (ragdoll: Ragdoll) => hardest(ragdoll, edgeRunPlane)

test('shoved within what its build holds at an edge, it steps no foot past it, teeters, arms circling, leans back, and stands 3 s later', async () => {
  const { run, impulse, past, fastest, leant, pelvis } = await atEdge(1, 1, held())
  const told = `${n(impulse, 1)} N·s`
  assert.ok(run.rose.has(S.teetering), `it teetered at the edge: ${told}`)
  assert.ok(past <= 0, `no ankle landed past the edge (${n(past)} m past it): ${told}`)
  assert.ok(fastest > 1.5, `its hands circled while it teetered (${n(fastest, 2)} m/s): ${told}`)
  assert.ok(leant >= LEANT, `its centre stood ${n(leant)} m behind its feet as it ended: ${told}`)
  assert.ok(!run.rose.has(S.lost), `its balance held (lost ${at(run.rose.get(S.lost))}): ${told}`)
  assert.ok(!run.has(S.fallen), `not fallen (${at(run.rose.get(S.fallen))}): ${told}`)
  assert.ok(pelvis > TOP + 0.7, `it stands on the platform (its pelvis ${n(pelvis)} m): ${told}`)
})

test('teetering with its windmill off, its hands stay under 1.5 m/s', async () => {
  const { run, impulse, fastest } = await atEdge(1, 0, held(1, 0))
  assert.ok(run.rose.has(S.teetering), `it teetered at the edge: ${n(impulse, 1)} N·s`)
  assert.ok(fastest < 1.5, `its hands moved at ${n(fastest, 2)} m/s at most`)
})

test('shoved past what its build holds there, it teeters 0.4 s — no foot past the edge, arms circling, trunk bent — and only then goes over', async () => {
  const hard = (ragdoll: Ragdoll) => HARD * inPlane(ragdoll)
  const { run, impulse, past, fastest, bent, pelvis } = await atEdge(1, 1, hard)
  const [teetered, lost, fallen] = [S.teetering, S.lost, S.fallen].map((bit) => run.rose.get(bit))
  const told = `${n(impulse, 1)} N·s, ${HARD} times the most it holds: teetered ${at(teetered)}, lost ${at(lost)}, fell ${at(fallen)}`
  assert.ok(teetered !== undefined && lost !== undefined && fallen !== undefined, told)
  assert.ok(seconds(lost - teetered) >= TEETERS, `it teetered ${TEETERS} s first: ${told}`)
  assert.ok(past <= 0, `no ankle landed past the edge (${n(past)} m past it): ${told}`)
  assert.ok(fastest > 1.5, `its hands circled (${n(fastest, 2)} m/s): ${told}`)
  assert.ok(bent >= BENT, `its trunk bent ${n(bent)} rad from its pelvis: ${told}`)
  assert.ok(lost <= fallen, `its balance went before it fell: ${told}`)
  assert.ok(pelvis < TOP, `it went over: its pelvis at ${n(pelvis)} m`)
})

test('its teeter off, the hardest shove its laws hold with it in the plane steps it off the edge and it falls', async () => {
  const most = await atEdge(1, 1, inPlane)
  const told = `${n(most.impulse, 1)} N·s, lost ${at(most.run.rose.get(S.lost))}`
  assert.ok(!most.run.rose.has(S.lost), `with its teeter it holds the most its laws give: ${told}`)
  const { run, past, pelvis } = await atEdge(0, 1, inPlane)
  assert.ok(!run.rose.has(S.teetering), 'no teeter')
  assert.ok(past > 0, `an ankle landed past the edge (${n(past)} m past it)`)
  assert.ok(run.rose.has(S.fallen), `it fell (${at(run.rose.get(S.fallen))})`)
  assert.ok(pelvis < TOP, `off the platform: its pelvis at ${pelvis.toFixed(3)} m`)
})

// The plane's model is the line's with its laws read across the shove's line too: its soles and
// its catch on that line — no width, no roundings apart —, it holds the line's shoves. The laws it
// keeps there that the line's leaves out — its stance's reference held within its soles' rounding
// before them, the ground's force within it behind them — bind only on a step with no teeter
// leaning it back.
test("its laws in the plane, its soles and its catch on the shove's line, give the line's shoves", async () => {
  const { ragdoll } = await standingBody({ at: [0, TOP, 0], scene: platform(-EDGE) })
  const body = edgeBody(ragdoll),
    line = edgeWindow(body, -EDGE)
  const plane = edgeWindow({ ...body, width: 0, apart: 0 }, -EDGE, edgeRunPlane)
  const told = `in the plane ${JSON.stringify(plane)}, on the line ${JSON.stringify(line)}`
  assert.deepEqual(plane, line, told)
})

test("its tuning's drop raised past the platform's height, the edge is a step down: it steps off", async () => {
  // 2.5 m in legs: deeper than the 2 m drop, which is then ground within reach.
  const drop = 2.5 / HUMANOID.leg
  const { run, pelvis } = await atEdge(1, 1, hardest, { teeter: { drop } })
  assert.ok(
    !run.rose.has(S.teetering),
    `no edge: it never teetered (${at(run.rose.get(S.teetering))})`,
  )
  assert.ok(pelvis < TOP, `it stepped down off the platform: its pelvis at ${pelvis.toFixed(3)} m`)
})

/** Seconds its weight stands back from the edge before its teeter ends; seconds it stands steady
 *  before that ends it too, and the speed under which it stands steady, m/s
 *  (`ragdollBalance.cpp` TEETER_BACK, STEADY_TIME, STEADY_SPEED). */
const TEETER_BACK = 0.3
const STEADY_TIME = 0.5
const STEADY_SPEED = 0.15
/** The shove back from the drop once it teeters, N·s: 0.6 m/s, its capture point some 0.2 m back
 *  (ω ≈ 3 rad/s) — behind the edge by the teeter's lean and reach within a few frames. */
const BACK = 40
/** How far from `TEETER_BACK` after its weight is back its teeter may end, s: the page reads its
 *  capture point a frame or two apart from the module. */
const BACK_SLACK = 0.15
/** How far short of `STEADY_TIME` it has stood steady when its teeter ends, at least, s. */
const STEADY_SHORT = 0.1
/** Frames after its teeter began before it is shoved back: its step at the edge has landed. */
const TEETERED = 36

/** The teeter's strengths its end is read at: whole, and half — its lean and reach halved. */
const STRENGTHS = [1, 0.5]

test('teetering, then shoved back from the drop, its teeter ends 0.3 s after its weight is back, before it stands steady — at half its strength too', async () => {
  for (const teeter of STRENGTHS) await backFromEdge(teeter)
})

/** Shoved back from the drop once it teeters at `teeter`: its teeter ends `TEETER_BACK` after its
 *  capture point is behind the edge by its lean and reach, both by `teeter`. */
async function backFromEdge(teeter: number) {
  const { ragdoll, run } = await standingBody({
    at: [0, TOP, 0],
    scene: platform(-EDGE),
    reflexes: { teeter },
  })
  shove(ragdoll, FRONT, held(teeter)(ragdoll))
  const settled = () => {
    const rose = run.rose.get(S.teetering)
    return rose !== undefined && run.frame >= rose + TEETERED
  }
  run.until(settled, 2)
  const began = `teeter ${teeter}: its teeter rose ${at(run.rose.get(S.teetering))}, fell ${at(run.fell.get(S.teetering))}`
  assert.ok(settled() && run.has(S.teetering), `teetering when shoved back: ${began}`)
  const body = motionOf(ragdoll)
  const behind = (tuned('teeter.lean') + tuned('teeter.reach')) * teeter * HUMANOID.leg
  const pushed = run.frame
  let back: number | undefined, ended: number | undefined
  let still = 0,
    stillThen = 0
  shove(ragdoll, [0, 0, 1], BACK)
  run.run(120, (frame) => {
    body.read()
    // Its capture point behind the edge (at `EDGE`, the drop toward −z) by the lean and the reach.
    if (back === undefined && body.capture(TOP).z - EDGE > behind) back = frame
    still = body.across() < STEADY_SPEED ? still + 1 : 0
    if (ended === undefined && !run.has(S.teetering)) [ended, stillThen] = [frame, still]
  })
  const told = `teeter ${teeter}: shoved back ${at(pushed)}, its weight back ${at(back)}, its teeter ended ${at(ended)}, steady for ${n(seconds(stillThen))} s then`
  assert.ok(
    back !== undefined && ended !== undefined,
    `its weight came back and its teeter ended: ${told}`,
  )
  const after = seconds(ended - back)
  assert.ok(
    after >= TEETER_BACK - BACK_SLACK && after <= TEETER_BACK + BACK_SLACK,
    `its teeter ended ${n(after)} s after its weight was back, ${TEETER_BACK} s asked: ${told}`,
  )
  assert.ok(
    seconds(stillThen) <= STEADY_TIME - STEADY_SHORT,
    `ended by its weight, not by standing steady ${STEADY_TIME} s: ${told}`,
  )
}

/** A ledge just past its calves' fronts — 0.05 m ahead of its ankles —, 2 cm on. */
const LEDGE = -0.07
/** The shove along the ledge, toward its left foot and a little toward the drop, and its N·s:
 *  its capture point some 0.3 m to the left and 0.15 m ahead as its step begins, the left foot's
 *  landing past the ledge and kept on it — along it. */
const ALONG = [-0.9, 0, -0.44] as const
const ALONG_PUSH = 50
/** How far along the edge a step goes to be one along it, m: past the shortest step a teeter takes
 *  (`ragdollEdge.cpp` EDGE_STEP, a tenth of a leg). */
const ALONG_STEP = 0.1

test('standing at a ledge and shoved along it, it steps along the edge, its sole landing on the ledge, before any fall', async () => {
  const { ragdoll, run } = await standingBody({ at: [0, TOP, 0], scene: platform(-LEDGE) })
  const feet = stepsOf(ragdoll, solesHeight(ragdoll))
  const length = Math.hypot(...ALONG)
  shove(ragdoll, [ALONG[0] / length, ALONG[1] / length, ALONG[2] / length], ALONG_PUSH)
  run.run(120, (frame) => feet.read(frame))
  const lost = run.rose.get(S.lost)
  const moved = feet.steps.map((s) => ({
    ...s,
    across: s.to ? Math.abs(s.to.x - s.from.x) : 0,
    out: s.to ? Math.abs(s.to.z - s.from.z) : 0,
  }))
  const told = `${
    moved
      .map(
        (s) =>
          `sole ${s.sole} up ${at(s.up)} down ${at(s.down)}, ${n(s.across)} m along, ${n(s.out)} m out, landed at z ${s.to ? n(s.to.z) : '-'}`,
      )
      .join('; ') || 'no step'
  }; lost ${at(lost)}`
  assert.ok(run.rose.has(S.teetering), `it teetered at the ledge: ${told}`)
  const along = moved.find(
    (s) =>
      s.down !== undefined &&
      (lost === undefined || s.down < lost) &&
      s.across >= ALONG_STEP &&
      s.out < s.across &&
      s.to!.z >= LEDGE,
  )
  assert.ok(
    along,
    `a step at least ${ALONG_STEP} m along the edge, landed on the ledge before any fall: ${told}`,
  )
})
