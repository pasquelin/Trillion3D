/**
 * The kinematic slab whose body the tests of a page's node on a browser's uneven frames read
 * (`kinematicFrames.test.ts`, `kinematicStops.test.ts`, `kinematicPace.test.ts`): made in a rig
 * stepped on the committed module (`pushRig`), its node moved frame by frame as a page moves one —
 * before each frame's commands go, as an animation writes one, or after its steps, as a page's
 * frame functions do —, its body read by a ray after every fixed step.
 */
import assert from 'node:assert/strict'
import { GRAVITY_PRESETS } from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { FRAME_JITTER, FRAME_MEANS, pushRig } from './bodyPushes.fixture.ts'
import { hitCoordinate, type Module } from './module.fixture.ts'

/** The slab: its side and its depth, m, its top at 0. */
const SIDE = 8
export const DEPTH = 0.5
/** The slab's steady speed along x, m/s. */
export const SPEED = 1.5
/** How far the slab's body's speed at a step may stray from its node's, as a share of it; how far
 *  from its node the stopped body may stand, and move once stopped, m: a float's rounding. */
export const SPEED_SHARE = 0.01
export const ON_NODE = 1e-5
/** The frames a test's node leaps, stops or turns back at: the first, then every `EVERY` frames,
 *  `EVENTS` times — each at its own share of the step clock's time owed —, its run going on
 *  `EVERY` frames past the last. */
export const FIRST = 30
export const EVERY = 13
export const EVENTS = 6
/** Where the rays that read the slab start along x, m, and how far they reach: past the slab at
 *  the end of its longest run, even carried beyond its node. */
const FROM = -10
const REACH = 100
/** The frames the slab is read after once its node stands still, then again. */
const STILL = 10

/** A rig the slab is made in (`pushRig`). */
type Rig = Awaited<ReturnType<typeof pushRig>>

/** Where along x a ray along +x at height `y` first meets a body of `jolt`, m (`hitCoordinate`):
 *  a ray that meets none fails the test, saying so. */
export function hitX(jolt: Module, y: number) {
  const x = hitCoordinate(jolt, [FROM, y, 0], [REACH, 0, 0], 0)
  assert.ok(!Number.isNaN(x), `a body met ${y} m up`)
  return x
}

/** A rig under earth's gravity with the kinematic slab in it, still at 0, and that slab. */
export async function slabbed() {
  const rig = await pushRig(GRAVITY_PRESETS.earth)
  const slab = new Mesh(box(SIDE, DEPTH, SIDE), new Material('meshStandard'))
  slab.position.set(0, -DEPTH / 2, 0)
  slab.physics = { type: 'kinematic' }
  rig.scene.add(slab)
  return { rig, slab }
}

/** `rig`'s slab's node left still `node` m along x, on frames from `next`: how far from it the
 *  slab's body stood `STILL` frames later, and how far it moved over as many more. */
export function stillOn(rig: Rig, next: () => number, node: number) {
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

/** `run` on frames about each of `FRAME_MEANS`, its node moved after each frame's steps when
 *  `late`, for each of `orders` — before the commands, then after the steps, unless told —: what
 *  it measured handed to `check` with those frames, said (`framesSaid`). */
export async function onFrames<T>(
  run: (mean: number, late: boolean) => Promise<T>,
  check: (measured: T, frames: string) => void,
  orders = [false, true],
) {
  for (const late of orders)
    for (const mean of FRAME_MEANS) check(await run(mean, late), framesSaid(mean, late))
}

/** How far beyond `carried` a body read at `xs` along x stood past `to`, the way the move from
 *  `from` to it went; -Infinity for no reading or no move. */
function pastBy(xs: readonly number[], from: number, to: number, carried: number) {
  const way = Math.sign(to - from)
  let past = -Infinity
  if (way !== 0) for (const x of xs) past = Math.max(past, way * (x - to) - carried)
  return past
}

/**
 * `slab`'s node in `rig` moved frame by frame as a page moves one (`frame`): written before each
 * frame's commands go, or after its steps when `late`, its body's middle read after every fixed
 * step. `node` is where it was put last; `past`, the most its body stood past the pose its steps
 * were driven after, the way that pose's move went, or past the place its node last turned back
 * at, the way it went there, beyond what may carry it there: nothing for a pose written before the
 * commands; what its node covers at `SPEED` over the simulation's lead on one written after the
 * steps of a frame before — the seconds simulated since it stood (`advanced`, one frame for the
 * pose driven after) less what the frame's steps leave owed (`left`): the most the simulation runs
 * past it.
 */
export function pageSlab(rig: Rig, slab: Mesh, late: boolean) {
  /** Its node's last three places, the newest first, and the way it went last (0 not yet). */
  let [node, was, before, way] = [0, 0, 0, 0]
  /** The place its node last turned back at, the way it went there (0 for none), and the seconds
   *  simulated since it stood there. */
  let turn = { place: 0, way: 0, since: 0 }
  let past = -Infinity
  /** What its node covers at `SPEED` over the simulation's lead on a pose written after the steps
   *  of a frame before, `since` seconds back; nothing on one written before the commands. */
  const carried = (since: number) => (late ? SPEED * (since - rig.clock.left) : 0)
  return {
    get node() {
      return node
    },
    get past() {
      return past
    },
    /** A frame `seconds` long, its node put at `place` of where it was, `stepped` told its body's
     *  middle after each step. */
    frame(seconds: number, place: (at: number) => number, stepped: (x: number) => void = () => {}) {
      const xs: number[] = []
      const move = () => {
        ;[before, was, node] = [was, node, place(node)]
        const going = Math.sign(node - was)
        if (going * way < 0) turn = { place: was, way, since: rig.clock.advanced }
        if (going !== 0) way = going
        slab.position.set(node, -DEPTH / 2, 0)
      }
      const read = () => {
        const x = hitX(rig.jolt, -DEPTH / 2) + SIDE / 2
        xs.push(x)
        stepped(x)
      }
      const kept = turn
      if (late) rig.frame(seconds, undefined, read, move)
      else rig.frame(seconds, move, read)
      kept.since += rig.clock.advanced
      // The pose its steps were driven after and the one before it: the frame's, written before
      // its commands; else the frame before's, written after that frame's steps — and a turn back
      // written after them is read from the next frame on.
      const [from, to] = late ? [before, was] : [was, node]
      const turned = late ? kept : turn
      past = Math.max(
        past,
        pastBy(xs, from, to, carried(rig.clock.advanced)),
        pastBy(xs, turned.place - turned.way, turned.place, carried(turned.since)),
      )
    },
  }
}
