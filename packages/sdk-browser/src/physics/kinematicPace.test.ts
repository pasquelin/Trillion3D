// A kinematic slab a page moves by its node along x on frames whose lengths stray as a browser's
// do, its node written before each frame's commands go — as an animation writes one — or after its
// steps — as a page's frame functions do (`onFrame`) —, set off again at once after a stop, or its
// speed doubled at once then brought back: read after every fixed step, its body takes its node's
// new speed from the frame the rule counts it in (`createKinematicMoves`,
// `bodies/kinematicMoves.ts`), and strays from its node's way meanwhile by no more than the change
// of speed covers over a step before the commands, over a frame after the steps
// (`kinematicSlab.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { FRAME_JITTER, unevenFrames } from './bodyPushes.fixture.ts'
import {
  EVENTS,
  FIRST,
  onFrames,
  pageSlab,
  slabbed,
  SPEED,
  SPEED_SHARE,
} from './kinematicSlab.fixture.ts'

/** The frames each of a test's paces lasts, from `FIRST` on, and those its node stands still for
 *  at a stop. */
const PACE = 26
const STOPPED = 6
/**
 * The frame taking steps, the one its node's speed changes in the first, from which its body goes
 * at its node's new speed, its node written before the commands, then after the steps
 * (`kinematicMoves.ts`). Set off again from still — before: the first frame taking steps ends on
 * its node's place, ahead of the simulation by what the clock owes, the second covers as much
 * less; after: the change's frame leaves it still, the next drives it onto its node, the two after
 * carry it no further than its node's two places, the fourth in full, and the frame taking steps
 * after the first to do so goes at its speed. Its speed changed — before: the first frame taking
 * steps goes across the change; after: the change's frame and the next two carry it at the speed
 * before, the third in full, and the frame taking steps after the first to do so at the new one.
 */
const COUNTED = { resumed: [3, 6], changed: [2, 5] }

/**
 * A kinematic slab alone, its node moved each frame along x at `SPEED` from the first, before the
 * frame's commands go or after its steps (`late`), on frames about `mean` (`unevenFrames`), and at
 * each of `EVENTS` frames `PACE` apart from `FIRST`, `resumed`: stopped `STOPPED` frames, then set
 * off again at once; else its speed doubled at once, then brought back at the next. The slab read
 * by a ray after every fixed step from each change of a moving node's speed on: how far the speed
 * of each step from the frame `COUNTED` says strayed from its node's; the most it stood off its
 * node's way at the simulation's time, beyond what it stood off it as the change came — after the
 * steps, the lead it set off with, kept (`driveAlong`) —, past what the change of speed covers
 * over a step before the commands, over the longest frame after the steps — the most the
 * simulation runs past its node's last place, and the lead it sets off with —; and how many of
 * the changes it was read after.
 */
async function paced(mean: number, late: boolean, resumed: boolean) {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(mean)
  const paged = pageSlab(rig, slab, late)
  const counted = COUNTED[resumed ? 'resumed' : 'changed'][late ? 1 : 0]
  const over = late ? mean * (1 + FRAME_JITTER) : PHYSICS_STEP
  /** The frame's length, its node's speed and its last change, the frames that took steps since
   *  that change, the body's last reading along x, how far off its node's way it stood then and as
   *  the change came. */
  let [seconds, speed, change, stepping, last, off, aside] = [0, SPEED, 0, -1, 0, 0, 0]
  let [strayed, beyond, changes] = [0, -Infinity, 0]
  /** The changes its speed was read after, and the frame's readings. */
  const read = new Set<number>()
  const xs: number[] = []
  const place = (node: number) => node + speed * seconds
  for (let frame = 0; frame < FIRST + PACE * EVENTS; frame++) {
    const [at, was] = [frame - FIRST, speed]
    // Stopped, then set off again; or doubled, then brought back.
    if (at >= 0 && at % PACE === 0) speed = resumed ? 0 : 3 * SPEED - was
    if (resumed && at >= 0 && at % PACE === STOPPED) speed = SPEED
    if (speed > 0 && speed !== was) {
      ;[change, stepping, aside] = [Math.abs(speed - was), 0, off]
      changes++
    }
    seconds = next()
    xs.length = 0
    paged.frame(seconds, place, (x) => {
      xs.push(x)
    })
    for (let j = 0; j < xs.length; j++) {
      // Its node's place at the step's time: its newest, less what it covers from then on.
      off = xs[j] - paged.node + speed * (rig.clock.left + (xs.length - 1 - j) * PHYSICS_STEP)
      if (stepping >= 0 && speed > 0) {
        beyond = Math.max(beyond, Math.abs(off - aside) - change * over)
        if (stepping >= counted - 1) {
          strayed = Math.max(strayed, Math.abs((xs[j] - last) / PHYSICS_STEP / speed - 1))
          read.add(changes)
        }
      }
      last = xs[j]
    }
    if (stepping >= 0 && xs.length > 0) stepping++
  }
  return { strayed, beyond, read: read.size }
}

/** `paced` on frames about each of `FRAME_MEANS`, in both orders: read after each change, at its
 *  node's new speed once counted, never further off its node's way than the change covers. */
function takesItsPace(resumed: boolean) {
  return onFrames(
    (mean, late) => paced(mean, late, resumed),
    ({ strayed, beyond, read }, frames) => {
      const said =
        `${frames}, ${resumed ? 'set off again after a stop' : 'its speed doubled or halved'} ` +
        `${EVENTS} times, read after ${read}: its speed ${(strayed * 100).toFixed(2)} % off ` +
        `once counted, ${beyond.toExponential(1)} m off its way beyond what the change covers`
      assert.ok(read === EVENTS, `read after each change: ${said}`)
      assert.ok(strayed < SPEED_SHARE, `at its node's new speed once counted: ${said}`)
      assert.ok(beyond < 0, `never further off its node's way than the change covers: ${said}`)
    },
  )
}

test('a slab whose node sets off again after a stop takes its speed, never far off its way', () =>
  takesItsPace(true))

test('a slab whose node doubles its speed at once takes it, never far off its way', () =>
  takesItsPace(false))
