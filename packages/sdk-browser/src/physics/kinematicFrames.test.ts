// A kinematic body a page moves by its node each frame (`createNodeFollower`), on frames whose
// lengths stray as a browser's do, its node written before the frame's commands go — as an
// animation writes one — or after the frame's steps — as a page's frame functions do (`onFrame`):
// driven where its node's move carries it by the time the frame's steps reach
// (`createKinematicMoves`, `bodies/kinematicMoves.ts`), it moves at its node's speed at every
// fixed step, a crate on it keeps its place on it, its node set metres ahead in one frame or in
// two running it goes there never thrown past it — carried past its last pose by no more than the
// simulation runs past a pose written after the frame's steps, not at all past one written before
// its commands —, and its node stopped, it stops on it. Stepped on the committed module as the
// worker steps it: each frame's kinematic moves over all its steps (`kinematicSlab.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { FRAME_JITTER, FRAME_MEANS, unevenFrames } from './bodyPushes.fixture.ts'
import {
  DEPTH,
  EVENTS,
  EVERY,
  FIRST,
  framesSaid,
  hitX,
  ON_NODE,
  pageSlab,
  slabbed,
  SPEED,
  SPEED_SHARE,
  stillOn,
} from './kinematicSlab.fixture.ts'

/** The rate the slab gathers its speed at, m/s², well under the 7 m/s² the crate's friction holds
 *  it by (0.7 g); how long it holds it, s. */
const GATHER = 1
const HOLD = 2
/** How long the crate, a unit cube, is left to settle on the slab first, s — short of a body's
 *  time to fall asleep. */
const SETTLE = 0.25
/** How far the crate may slide on the slab while it moves, m. */
const SLID = 0.005
/** How far the slab's node is set ahead, m; how far its body may go back on itself, m: what its
 *  node covers in a step, and a float's rounding. */
const LEAP = 3
const PAST = SPEED * PHYSICS_STEP + ON_NODE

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
 * fixed step: the most its body stood past the pose its steps were driven after beyond what may
 * carry it there (`pageSlab`), the most it went back on itself, and how still on its node it
 * stood once its node stopped (`stillOn`).
 */
async function leaped(mean: number, late: boolean) {
  const { rig, slab } = await slabbed()
  // Its body made, still.
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(mean)
  const hitch = PHYSICS_STEP + 1.5 * mean * (1 + FRAME_JITTER)
  const paged = pageSlab(rig, slab, late)
  let [seconds, leap, furthest, back] = [0, 0, -Infinity, 0]
  let leapt = false
  // The page's move of its node in the frame: at its speed, and the leap once.
  const place = (node: number) => node + SPEED * seconds + leap
  // Its middle, along the ray through its side.
  const stepped = (x: number) => {
    furthest = Math.max(furthest, x)
    back = Math.max(back, furthest - x)
  }
  for (let time = 0, leaping = false; time < HOLD; time += seconds) {
    seconds = leaping ? hitch : next()
    leaping = !leapt && time >= HOLD / 2
    if (leaping) leapt = true
    leap = leaping ? LEAP : 0
    paged.frame(seconds, place, stepped)
  }
  return { past: paged.past, back, ...stillOn(rig, next, paged.node) }
}

test('a slab whose node is set metres ahead once goes onto it, never thrown past it', async () => {
  for (const late of [false, true]) {
    for (const mean of FRAME_MEANS) {
      const { past, back, off, moved } = await leaped(mean, late)
      const said =
        `${framesSaid(mean, late)}, set ${LEAP} m ahead once: ${past.toFixed(4)} m past its ` +
        `node beyond what carries it there and ${back.toFixed(4)} m back at most; stopped ` +
        `${off.toExponential(1)} m off its node, then moved ${moved.toExponential(1)} m`
      assert.ok(past < ON_NODE, `never past its node but as far as it is carried: ${said}`)
      assert.ok(back < PAST, `never back on itself by more than a step's move: ${said}`)
      assert.ok(off < ON_NODE && moved < ON_NODE, `stopped on its node: ${said}`)
    }
  }
})

/**
 * A kinematic slab alone, its node moved each frame at `SPEED` along x from the first, before the
 * frame's commands go or after its steps (`late`), on frames about `mean` (`unevenFrames`), and
 * set `LEAP` m further in two frames running at each of `EVENTS` frames (`FIRST`, `EVERY`) — as a
 * page puts a thing back in two writes, or the clock's catch-up cuts two long frames short —: the
 * most its body stood past the pose its steps were driven after beyond what may carry it there
 * (`pageSlab`).
 */
async function leapedTwice(mean: number, late: boolean) {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(mean)
  const paged = pageSlab(rig, slab, late)
  let [seconds, leap] = [0, 0]
  const place = (node: number) => node + SPEED * seconds + leap
  for (let frame = 0; frame < FIRST + EVERY * EVENTS; frame++) {
    seconds = next()
    leap = frame >= FIRST && (frame - FIRST) % EVERY < 2 ? LEAP : 0
    paged.frame(seconds, place)
  }
  return paged.past
}

test('a slab whose node leaps two frames running is never thrown past it', async () => {
  for (const late of [false, true]) {
    for (const mean of FRAME_MEANS) {
      const past = await leapedTwice(mean, late)
      const said =
        `${framesSaid(mean, late)}, set ${LEAP} m ahead twice running ${EVENTS} times: ` +
        `${past.toFixed(4)} m past its node beyond what carries it there at most`
      assert.ok(past < ON_NODE, `never past its node but as far as it is carried: ${said}`)
    }
  }
})
