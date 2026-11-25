// A kinematic slab a page moves by its node at a steady speed on frames whose lengths stray as a
// browser's do, its node written before each frame's commands go — as an animation writes one —
// or after its steps — as a page's frame functions do (`onFrame`) —, stopped at once for a while
// or sent back the way it came at several frames, each at its own share of the step clock's time
// owed: read after every fixed step, its body is never thrown past its node nor the place it
// turned back at — not at all past a pose written before the commands, no further past one written
// after the steps than the simulation runs past it (`createKinematicMoves`,
// `bodies/kinematicMoves.ts`) —; stopped, it stands on its node from the frame after its steps
// brought it there; sent back, it goes back at its node's speed (`kinematicSlab.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { unevenFrames } from './bodyPushes.fixture.ts'
import {
  EVENTS,
  EVERY,
  FIRST,
  ON_NODE,
  onFrames,
  pageSlab,
  slabbed,
  SPEED,
  SPEED_SHARE,
} from './kinematicSlab.fixture.ts'

/** The frames the node stands still at each stop. */
const STOPPED = 6

/**
 * A kinematic slab alone, its node moved each frame at `SPEED` along x from the first, before the
 * frame's commands go or after its steps (`late`), on frames about `mean` (`unevenFrames`), and at
 * each of `EVENTS` frames (`FIRST`, `EVERY`) stopped at once, its place written still for
 * `STOPPED` frames, then set off again at once — or, `turning`, sent back the way it came. The
 * slab read by a ray after every fixed step: the most its body stood past the pose its steps were
 * driven after, or the place its node turned back at, beyond what may carry it there
 * (`pageSlab`); stopped, how far from its node it stood after each frame from the second taking
 * steps on — the first may carry it past, the second brings it back —; sent back, how far the
 * speed of each step from the third such frame on strayed from its node's; and how many of its
 * stops or turns those were read after.
 */
async function stopsOrTurns(mean: number, late: boolean, turning: boolean) {
  const { rig, slab } = await slabbed()
  rig.frame(PHYSICS_STEP)
  const next = unevenFrames(mean)
  const paged = pageSlab(rig, slab, late)
  /** The frame's length, the way its node goes and whether it stands still, the frames that took
   *  steps since the last stop or turn, and the body's last reading along x. */
  let [seconds, way, still, stepping, last] = [0, 1, false, -1, 0]
  /** What `off` and `strayed` read, the stop or turn its node is at, from 0, and those its body
   *  was read after. */
  let [off, strayed, nth] = [0, 0, -1]
  const read = new Set<number>()
  const place = (node: number) => (still ? node : node + way * SPEED * seconds)
  const stepped = (x: number) => {
    const speed = Math.abs(x - last) / PHYSICS_STEP
    if (turning && stepping >= 2) {
      strayed = Math.max(strayed, Math.abs(speed / SPEED - 1))
      read.add(nth)
    }
    last = x
  }
  for (let frame = 0; frame < FIRST + EVERY * EVENTS; frame++) {
    const at = frame - FIRST
    if (at >= 0 && at % EVERY === 0) {
      stepping = 0
      nth++
      if (turning) way = -way
    }
    still = !turning && at >= 0 && at % EVERY < STOPPED
    seconds = next()
    const steps = rig.clock.steps
    paged.frame(seconds, place, stepped)
    if (stepping >= 0 && rig.clock.steps > steps) stepping++
    if (still && stepping >= 2) {
      off = Math.max(off, Math.abs(last - paged.node))
      read.add(nth)
    }
  }
  return { past: paged.past, off, strayed, read: read.size }
}

/** `stopsOrTurns` on frames about each of `FRAME_MEANS`, in both orders: read after each stop or
 *  turn, never thrown past its node, stopped on it, sent back at its speed. */
function followsItsNode(turning: boolean) {
  return onFrames(
    (mean, late) => stopsOrTurns(mean, late, turning),
    ({ past, off, strayed, read }, frames) => {
      const said =
        `${frames}, ${turning ? 'sent back' : 'stopped'} at once ${EVENTS} times, read after ` +
        `${read}: ${past.toExponential(1)} m past its node beyond what carries it there at ` +
        `most, ${off.toExponential(1)} m off it stopped, its speed ` +
        `${(strayed * 100).toFixed(2)} % off sent back`
      assert.ok(read === EVENTS, `read after each time: ${said}`)
      assert.ok(past < ON_NODE, `never past its node but as far as it is carried: ${said}`)
      assert.ok(off < ON_NODE, `stopped, on its node from the frame after: ${said}`)
      assert.ok(strayed < SPEED_SHARE, `sent back, at its node's speed: ${said}`)
    },
  )
}

test('a slab whose node stops at once is never thrown past it, then stands on it', () =>
  followsItsNode(false))

test('a slab whose node turns back at once is never thrown past it, goes back at its speed', () =>
  followsItsNode(true))
