// A kinematic body a page moves by its node each frame (`createNodeFollower`), on frames whose
// lengths stray as a browser's do, its node written before the frame's commands go — as an
// animation writes one — or after the frame's steps — as a page's frame functions do (`onFrame`):
// driven where its node's move carries it by the time the frame's steps reach
// (`createKinematicMoves`, `bodies/bodies.ts`), it moves at its node's speed at every fixed step,
// a crate on it keeps its place on it, its node set metres ahead in one frame it goes there
// without passing it, and its node stopped, it stops on it. Stepped on the committed module as
// the worker steps it: each frame's kinematic moves over all its steps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { HIT_AT } from '../../../sdk-core/src/physics/layout.ts'
import { GRAVITY_PRESETS, PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { FRAME_JITTER, FRAME_MEANS, pushRig, unevenFrames } from './bodyPushes.fixture.ts'
import { rayQuery, type Module } from './module.fixture.ts'

/** The slab: its side and its depth, m, its top at 0; the crate on it a unit cube. */
const SIDE = 8
const DEPTH = 0.5
/** The slab's steady speed along x, m/s; the rate it gathers it at, m/s², well under the 7 m/s²
 *  the crate's friction holds it by (0.7 g); how long it holds it, s. */
const SPEED = 1.5
const GATHER = 1
const HOLD = 2
/** How long the crate is left to settle on the slab first, s — short of a body's time to fall
 *  asleep —, and the frames the slab is read after once its node stands still, then again. */
const SETTLE = 0.25
const STILL = 10
/** Where the rays that read the slab and the crate start along x, m, and how far they reach: past
 *  the slab even carried metres beyond its node. */
const FROM = -10
const REACH = 40
/** How far the slab's body's speed at a step may stray from its node's, as a share of it; how
 *  far the crate may slide on it while it moves, m; how far from its node the stopped body may
 *  stand, and move once stopped, m: a float's rounding. */
const SPEED_SHARE = 0.01
const SLID = 0.005
const ON_NODE = 1e-5
/** How far the slab's node is set ahead once, m; how far its body may stand past its node, or go
 *  back on itself, m: what its node covers in a step — the body runs ahead of its node's time by
 *  less than a step, what the frames' steps leave owed staying within one —, and a float's
 *  rounding. */
const LEAP = 3
const PAST = SPEED * PHYSICS_STEP + ON_NODE

type Rig = Awaited<ReturnType<typeof pushRig>>

/** Where along x a ray along +x at height `y` first meets a body of `jolt`, m. */
function hitX(jolt: Module, y: number) {
  const hit = jolt.cast(rayQuery([FROM, y, 0], [REACH, 0, 0]))
  assert.notEqual(hit[HIT_AT.body], NO_INDEX, `a body met ${y} m up`)
  return new Float32Array(hit.buffer)[HIT_AT.point]
}

/** A rig under earth's gravity with the kinematic slab in it, still at 0, and that slab. */
async function slabbed() {
  const rig = await pushRig(GRAVITY_PRESETS.earth)
  const slab = new Mesh(box(SIDE, DEPTH, SIDE), new Material('meshStandard'))
  slab.position.set(0, -DEPTH / 2, 0)
  slab.physics = { type: 'kinematic' }
  rig.scene.add(slab)
  return { rig, slab }
}

/** `rig`'s slab's node left still `node` m along x, on frames from `next`: how far from it the
 *  slab's body stood `STILL` frames later, and how far it moved over as many more. */
function stillOn(rig: Rig, next: () => number, node: number) {
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const stopped = hitX(rig.jolt, -DEPTH / 2)
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const after = hitX(rig.jolt, -DEPTH / 2)
  return { off: Math.abs(stopped + SIDE / 2 - node), moved: Math.abs(after - stopped) }
}

/** Frames about `mean`, a node moved in each after its steps when `late`, as a message says it. */
const framesSaid = (mean: number, late: boolean) =>
  `frames of ${(mean * 1000).toFixed(3)} ms ± ${FRAME_JITTER * 100} %, moved ` +
  (late ? "after each frame's steps" : "before each frame's commands")

/**
 * A kinematic slab with a crate on it, its node moved each frame as a page moves one — gathering
 * `GATHER` to `SPEED`, holding it `HOLD` s, then left still at once — before the frame's commands
 * go, or after its steps (`late`), on frames of lengths about `mean` (`unevenFrames`), the slab
 * and the crate read by rays after every fixed step: the most the slab's body's speed at a step
 * strayed from `SPEED` once the frames' commands had carried that speed a step's time (a step
 * before then reaches back into its gathering; a move after a frame's steps goes with the next
 * frame's commands), the most the crate slid on it while it moved, how far from its node the
 * slab's body stood once it stood still, and how far it moved after (`stillOn`).
 */
async function ridden(mean: number, late: boolean) {
  const { rig, slab } = await slabbed()
  rig.cube(0, 0.5, 0)
  rig.frames(PHYSICS_STEP, SETTLE)
  // Its left side and the crate's, along the rays through their middles.
  const read = () => [hitX(rig.jolt, -DEPTH / 2), hitX(rig.jolt, 0.5)]
  let [x, crate] = read()
  const place = crate - x
  const next = unevenFrames(mean)
  let [speed, node, held, carried, strayed, slid] = [0, 0, 0, 0, 0, 0]
  /** The frame's length, and whether its commands had carried its node's speed a step's time as
   *  it began. */
  let seconds = 0,
    steady = false
  // The page's move of its node in the frame, as a scene's gathering floor moves one.
  const move = () => {
    speed = Math.min(SPEED, speed + GATHER * seconds)
    node += speed * seconds
    slab.position.set(node, -DEPTH / 2, 0)
  }
  const stepped = () => {
    const was = x
    ;[x, crate] = read()
    if (steady) strayed = Math.max(strayed, Math.abs((x - was) / PHYSICS_STEP / SPEED - 1))
    slid = Math.max(slid, Math.abs(crate - x - place))
  }
  const [beforeSend, afterSteps] = late ? [undefined, move] : [move, undefined]
  while (held < HOLD) {
    seconds = next()
    steady = carried >= PHYSICS_STEP
    // The speed the frame before's move wrote: a move after its steps goes with this frame's.
    const written = speed === SPEED
    rig.frame(seconds, beforeSend, stepped, afterSteps)
    if (late ? written : speed === SPEED) carried += seconds
    if (speed === SPEED) held += seconds
  }
  return { strayed, slid, ...stillOn(rig, next, node) }
}

/** `ridden` on frames about each of `FRAME_MEANS`, its node moved after each frame's steps when
 *  `late`: at its node's speed at every step, its crate riding it, stopped on its node. */
async function ridesItsNode(late: boolean) {
  for (const mean of FRAME_MEANS) {
    const { strayed, slid, off, moved } = await ridden(mean, late)
    const said =
      `${framesSaid(mean, late)}: its speed ${(strayed * 100).toFixed(2)} % off at worst, the ` +
      `crate slid ${slid.toFixed(4)} m; stopped ${off.toExponential(1)} m off its node, then ` +
      `moved ${moved.toExponential(1)} m`
    assert.ok(strayed < SPEED_SHARE, `at its node's speed at every step: ${said}`)
    assert.ok(slid < SLID, `its crate rides it: ${said}`)
    assert.ok(off < ON_NODE && moved < ON_NODE, `stopped on its node: ${said}`)
  }
}

test('on uneven frames a slab keeps its node’s speed, carries its crate, stops on it', () =>
  ridesItsNode(false))

test('its node moved after each frame’s steps, a slab keeps its speed, carries its crate', () =>
  ridesItsNode(true))

/**
 * A kinematic slab alone, its node moved each frame at `SPEED` along x from the first, before the
 * frame's commands go or after its steps (`late`), on frames about `mean` (`unevenFrames`), and
 * set `LEAP` m further in one frame halfway through `HOLD` — as a page puts a thing back in its
 * place —, the frame after that one a step and one and a half of the longest frames long, a
 * page's hitch: its steps carry a pose written after the frame before's steps on by more than
 * half the seconds that frame's move took, the leap's too. The slab read by a ray after every
 * fixed step: the most its body stood past its node once each frame's moves were made, the most
 * it went back on itself, and how still on its node it stood once its node stopped (`stillOn`).
 */
async function leaped(mean: number, late: boolean) {
  const { rig, slab } = await slabbed()
  // Its body made, still.
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(mean)
  const hitch = PHYSICS_STEP + 1.5 * mean * (1 + FRAME_JITTER)
  let [node, leap, seconds, past, back] = [0, 0, 0, 0, 0]
  let [reached, furthest] = [-Infinity, -Infinity]
  let leapt = false
  // The page's move of its node in the frame: at its speed, and the leap once.
  const move = () => {
    node += SPEED * seconds + leap
    leap = 0
    slab.position.set(node, -DEPTH / 2, 0)
  }
  // Its middle, along the ray through its side.
  const stepped = () => {
    const x = hitX(rig.jolt, -DEPTH / 2) + SIDE / 2
    reached = Math.max(reached, x)
    furthest = Math.max(furthest, x)
    back = Math.max(back, furthest - x)
  }
  const [beforeSend, afterSteps] = late ? [undefined, move] : [move, undefined]
  for (let time = 0, leaping = false; time < HOLD; time += seconds) {
    seconds = leaping ? hitch : next()
    leaping = !leapt && time >= HOLD / 2
    if (leaping) [leap, leapt] = [LEAP, true]
    reached = -Infinity
    rig.frame(seconds, beforeSend, stepped, afterSteps)
    past = Math.max(past, reached - node)
  }
  return { past, back, ...stillOn(rig, next, node) }
}

test('a slab whose node is set metres ahead in one frame goes onto it, never past it', async () => {
  for (const late of [false, true]) {
    for (const mean of FRAME_MEANS) {
      const { past, back, off, moved } = await leaped(mean, late)
      const said =
        `${framesSaid(mean, late)}, set ${LEAP} m ahead once: ${past.toFixed(4)} m past its ` +
        `node and ${back.toFixed(4)} m back at most; stopped ${off.toExponential(1)} m off its ` +
        `node, then moved ${moved.toExponential(1)} m`
      assert.ok(past < PAST, `never past its node by more than a step's move: ${said}`)
      assert.ok(back < PAST, `never back on itself by more than a step's move: ${said}`)
      assert.ok(off < ON_NODE && moved < ON_NODE, `stopped on its node: ${said}`)
    }
  }
})
