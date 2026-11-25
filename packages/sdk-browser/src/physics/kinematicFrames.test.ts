// A kinematic body a page moves by its node each frame (`createNodeFollower`), on frames whose
// lengths stray as a browser's do: driven to where its node stood at the simulation's time
// (`createKinematicMoves`, `bodies/bodies.ts`), it moves at its node's speed at every fixed step,
// a crate on it keeps its place on it, and its node stopped, it stops on it. Stepped on the
// committed module as the worker steps it: each frame's kinematic moves over all its steps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { mulberry32 } from '../../../math/src/sequence/random.ts'
import { HIT_AT } from '../../../sdk-core/src/physics/layout.ts'
import { GRAVITY_PRESETS, PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { pushRig } from './bodyPushes.fixture.ts'
import { rayQuery, type Module } from './module.fixture.ts'

/** The frames' mean lengths, s — a page drawn 60 and 120 times a second —, how far each strays
 *  from it either way at most, as a share of it — a browser's frames under load —, and the seed
 *  their lengths are drawn from: the same frames at every run. */
const MEANS = [1 / 60, 1 / 120]
const JITTER = 0.3
const SEED = 1527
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

/** Frame lengths about `mean`, `JITTER` of it either way at most, drawn from `SEED`. */
function frameLengths(mean: number) {
  const random = mulberry32(SEED)
  return () => mean * (1 + JITTER * (2 * random() - 1))
}

/** Where along x a ray along +x at height `y` first meets a body of `jolt`, m. */
function hitX(jolt: Module, y: number) {
  const hit = jolt.cast(rayQuery([FROM, y, 0], [REACH, 0, 0]))
  assert.notEqual(hit[HIT_AT.body], NO_INDEX, `a body met ${y} m up`)
  return new Float32Array(hit.buffer)[HIT_AT.point]
}

/**
 * A kinematic slab with a crate on it, its node moved each frame as a page moves one — gathering
 * `GATHER` to `SPEED`, holding it `HOLD` s, then left still at once —, on frames of lengths about
 * `mean` (`frameLengths`), the slab and the crate read by rays after every fixed step: the most
 * the slab's body's speed at a step strayed from `SPEED` once its node had held it a step's time
 * (a step before then reaches back into its gathering), the most the crate slid on it while it
 * moved, how far from its node the slab's body stood once it stood still, and how far it moved
 * after.
 */
async function ridden(mean: number) {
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
  const next = frameLengths(mean)
  let [speed, node, held, strayed, slid] = [0, 0, 0, 0, 0]
  /** The frame's length, and whether its node had held its speed a step's time as it began. */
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
  while (held < HOLD) {
    seconds = next()
    steady = held >= PHYSICS_STEP
    rig.frame(seconds, move, stepped)
    if (speed === SPEED) held += seconds
  }
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const stopped = hitX(rig.jolt, -DEPTH / 2)
  for (let f = 0; f < STILL; f++) rig.frame(next())
  const after = hitX(rig.jolt, -DEPTH / 2)
  const off = Math.abs(stopped + SIDE / 2 - node)
  return { strayed, slid, off, moved: Math.abs(after - stopped) }
}

test('on uneven frames a slab keeps its node’s speed, carries its crate, stops on it', async () => {
  for (const mean of MEANS) {
    const { strayed, slid, off, moved } = await ridden(mean)
    const said =
      `frames of ${(mean * 1000).toFixed(3)} ms ± ${JITTER * 100} %: its speed ` +
      `${(strayed * 100).toFixed(2)} % off at worst, the crate slid ${slid.toFixed(4)} m; ` +
      `stopped ${off.toExponential(1)} m off its node, then moved ${moved.toExponential(1)} m`
    assert.ok(strayed < SPEED_SHARE, `at its node's speed at every step: ${said}`)
    assert.ok(slid < SLID, `its crate rides it: ${said}`)
    assert.ok(off < ON_NODE && moved < ON_NODE, `stopped on its node: ${said}`)
  }
})
