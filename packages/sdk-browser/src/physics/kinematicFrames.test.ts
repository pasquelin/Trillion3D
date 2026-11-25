// A kinematic body a page moves by its node each frame (`createNodeFollower`), on frames whose
// lengths stray as a browser's do, its node written before the frame's commands go — as an
// animation writes one — or after the frame's steps — as a page's frame functions do (`onFrame`):
// driven where its node's move carries it by the time the frame's steps reach
// (`createKinematicMoves`, `bodies/bodies.ts`), it moves at its node's speed at every fixed step,
// a crate on it keeps its place on it, and its node stopped, it stops on it. Stepped on the
// committed module as the worker steps it: each frame's kinematic moves over all its steps.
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
/** Where the rays that read the slab and the crate start along x, m, and how far they reach. */
const FROM = -10
const REACH = 20
/** How far the slab's body's speed at a step may stray from its node's, as a share of it; how
 *  far the crate may slide on it while it moves, m; how far from its node the stopped body may
 *  stand, and move once stopped, m: a float's rounding. */
const SPEED_SHARE = 0.01
const SLID = 0.005
const ON_NODE = 1e-5

/** Where along x a ray along +x at height `y` first meets a body of `jolt`, m. */
function hitX(jolt: Module, y: number) {
  const hit = jolt.cast(rayQuery([FROM, y, 0], [REACH, 0, 0]))
  assert.notEqual(hit[HIT_AT.body], NO_INDEX, `a body met ${y} m up`)
  return new Float32Array(hit.buffer)[HIT_AT.point]
}

/**
 * A kinematic slab with a crate on it, its node moved each frame as a page moves one — gathering
 * `GATHER` to `SPEED`, holding it `HOLD` s, then left still at once — before the frame's commands
 * go, or after its steps (`late`), on frames of lengths about `mean` (`unevenFrames`), the slab
 * and the crate read by rays after every fixed step: the most the slab's body's speed at a step
 * strayed from `SPEED` once the frames' commands had carried that speed a step's time (a step
 * before then reaches back into its gathering; a move after a frame's steps goes with the next
 * frame's commands), the most the crate slid on it while it moved, how far from its node the
 * slab's body stood once it stood still, and how far it moved after.
 */
async function ridden(mean: number, late: boolean) {
  const rig = await pushRig(GRAVITY_PRESETS.earth)
  const slab = new Mesh(box(SIDE, DEPTH, SIDE), new Material('meshStandard'))
  slab.position.set(0, -DEPTH / 2, 0)
  slab.physics = { type: 'kinematic' }
  rig.scene.add(slab)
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
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const stopped = hitX(rig.jolt, -DEPTH / 2)
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const after = hitX(rig.jolt, -DEPTH / 2)
  const off = Math.abs(stopped + SIDE / 2 - node)
  return { strayed, slid, off, moved: Math.abs(after - stopped) }
}

/** `ridden` on frames about each of `FRAME_MEANS`, its node moved after each frame's steps when
 *  `late`: at its node's speed at every step, its crate riding it, stopped on its node. */
async function ridesItsNode(late: boolean) {
  for (const mean of FRAME_MEANS) {
    const { strayed, slid, off, moved } = await ridden(mean, late)
    const order = late ? "after each frame's steps" : "before each frame's commands"
    const said =
      `frames of ${(mean * 1000).toFixed(3)} ms ± ${FRAME_JITTER * 100} %, moved ${order}: ` +
      `its speed ${(strayed * 100).toFixed(2)} % off at worst, the crate slid ` +
      `${slid.toFixed(4)} m; stopped ${off.toExponential(1)} m off its node, then moved ` +
      `${moved.toExponential(1)} m`
    assert.ok(strayed < SPEED_SHARE, `at its node's speed at every step: ${said}`)
    assert.ok(slid < SLID, `its crate rides it: ${said}`)
    assert.ok(off < ON_NODE && moved < ON_NODE, `stopped on its node: ${said}`)
  }
}

test('on uneven frames a slab keeps its node’s speed, carries its crate, stops on it', () =>
  ridesItsNode(false))

test('its node moved after each frame’s steps, a slab keeps its speed, carries its crate', () =>
  ridesItsNode(true))
