// A kinematic body a page moves by its node reads the velocity its body runs at: the worker sends
// no pose of a kinematic body, so its velocity is the one its moves give it as each frame's
// commands go (`tellVelocities`, `bodies/kinematicMoves.ts`) — what `physics.velocity` and the
// bodies near a point (`bodies/bodiesNear.ts`) read —, where it read zero whatever its speed.
// Measured against the body itself: a ray reads its place after every fixed step on the committed
// module, on frames whose lengths stray as a browser's do (`kinematicSlab.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { unevenFrames } from './bodyPushes.fixture.ts'
import { DEPTH, hitX, slabbed, SPEED, SPEED_SHARE } from './kinematicSlab.fixture.ts'

/** Frames the slab runs, then stands still. */
const RUN = 60,
  STILL = 4
/** How fast the turning slab turns about y, rad/s. */
const RATE = 1.2

/** The slab run `RUN` frames, then still: the most its velocity strayed from its body's speed
 *  over each frame's steps, as a share of `SPEED`, and the frames read; its node written before
 *  each frame's commands go, or after its steps when `late` (`onFrame`). */
async function runSlab(late: boolean) {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(1 / 60)
  let node = 0,
    last = hitX(rig.jolt, -DEPTH / 2),
    worst = 0,
    read = 0
  for (let f = 0; f < RUN + STILL; f++) {
    const seconds = next(),
      speeds: number[] = []
    const still = f >= RUN
    const move = () => {
      if (!still) node += SPEED * seconds
      slab.position.set(node, -DEPTH / 2, 0)
    }
    const stepped = () => {
      const x = hitX(rig.jolt, -DEPTH / 2)
      speeds.push((x - last) / PHYSICS_STEP)
      last = x
    }
    if (late) rig.frame(seconds, undefined, stepped, move)
    else rig.frame(seconds, move, stepped)
    const v = slab.physics!.velocity
    // Its first two frames start it from no move known; a frame of no step moves nothing.
    if (f < 2 || !speeds.length) continue
    // Past the frame its node stopped in, whose steps still carry it onto its node — the one
    // after, written late —, it stands.
    if (f > RUN + (late ? 1 : 0)) {
      assert.deepEqual([v.x, v.y, v.z], [0, 0, 0], `still at frame ${f}`)
      continue
    }
    for (const speed of speeds)
      worst = Math.max(worst, Math.abs(v.x - speed) / SPEED, Math.abs(v.y), Math.abs(v.z))
    read++
  }
  return { worst, read }
}

test("a kinematic body's velocity is the speed its body runs at over each frame's steps, and zero once its node stops", async () => {
  for (const late of [false, true]) {
    const { worst, read } = await runSlab(late),
      said = `written ${late ? 'after the steps' : 'before the commands'}`
    assert.ok(read > RUN / 2, `read ${read} frames, ${said}`)
    assert.ok(worst < SPEED_SHARE, `${(worst * 100).toFixed(3)} % off its body's speed, ${said}`)
  }
})

test("a turning kinematic body's angular velocity is its node's rate", async () => {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(1 / 60)
  let angle = 0,
    worst = 0
  for (let f = 0; f < RUN; f++) {
    const seconds = next()
    rig.frame(seconds, () => {
      angle += RATE * seconds
      slab.rotation.set(0, angle, 0)
    })
    if (f < 2) continue
    const w = slab.physics!.angularVelocity,
      v = slab.physics!.velocity
    worst = Math.max(worst, Math.abs(w.y / RATE - 1), Math.abs(w.x), Math.abs(w.z), v.length())
  }
  assert.ok(worst < SPEED_SHARE, `${(worst * 100).toFixed(3)} % off its node's rate`)
})

test("a frame of no step leaves a kinematic body's velocity as its last steps left it, on a display of 144 images a second", async () => {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(1 / 144)
  let node = 0,
    before = 0,
    idle = 0,
    stepped = 0
  for (let f = 0; f < 3000; f++) {
    const seconds = next()
    let steps = 0
    const move = () => {
      node += SPEED * seconds
      slab.position.set(node, -DEPTH / 2, 0)
    }
    rig.frame(seconds, move, () => steps++)
    const v = slab.physics!.velocity.x
    // Its first two frames of steps start it from no move known.
    if (steps > 0) stepped++
    if (stepped < 3) continue
    if (steps === 0) {
      idle++
      assert.equal(v, before, `frame ${f}, of no step`)
    }
    assert.ok(Math.abs(v / SPEED - 1) < SPEED_SHARE, `frame ${f}: ${v} m/s`)
    before = v
  }
  assert.ok(idle > 1000, `${idle} frames of no step`)
})
