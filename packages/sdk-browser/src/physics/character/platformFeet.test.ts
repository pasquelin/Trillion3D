// The character standing on a kinematic lift is drawn with its feet on the lift as the frame draws
// it, whatever the frames' lengths and the moment the page moves the lift, and stands on it in the
// simulation, going up as going down (#1361). Run whole, page and worker, in one world for the
// file (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { FRAME_JITTER, unevenFrames } from '../bodyPushes.fixture.ts'
import { ground, liveWorld } from '../session/liveWorld.fixture.ts'

/** The lift's half height, m; its speed, m/s; the rate its swing turns at, rad/s, and so its
 *  swing's half height, m, and its greatest acceleration, m/s² (less than the fall's). */
const HALF = 0.5
const SPEED = 1.5
const RATE = 2
const AMPLITUDE = SPEED / RATE
const ACCELERATION = SPEED * RATE
/** Frames the character settles on the still lift, then frames the lift moves; the first frames of
 *  a move, where the lift sets off, are left out. */
const SETTLE = 40
const RUN = 120
const SETTING_OFF = 3
/** A float's rounding of a place some metres off the origin, m. */
const ROUNDING = 1e-4

const STILL = { wishX: 0, wishZ: 0 }

const world = await liveWorld()
world.scene.add(ground())
world.frames(2)
const make = world.physics.character.body()
assert.ok(make, 'the session makes the character')
const character = make({ ...HUMAN_BODY })
let feet = character.feet
const control = () => void (feet = character.advance(0, STILL))
let lifts = 0
test.after(() => world.restore())

/** Where each way of moving puts the lift's centre `t` s after it sets off from `y`. */
const MOVES = {
  rising: (y: number, t: number) => y + SPEED * t,
  falling: (y: number, t: number) => y - SPEED * t,
  swinging: (y: number, t: number) => y + AMPLITUDE * (1 - Math.cos(RATE * t)),
}

/** The largest gap between the drawn feet and the drawn lift's top, m, over a lift moved `move`
 *  on frames about `mean` s long; the page moves it after the frame's commands (`late`, a
 *  `beforeFrame` hook) or before them (an animation). Each run has a lift of its own, 20 m from
 *  the last, 5 m up. */
function largestGap(move: keyof typeof MOVES, mean: number, late: boolean) {
  const x = 20 * ++lifts,
    from = 5
  const lift = new Mesh(box(6, 2 * HALF, 6), new Material('meshStandard'))
  lift.position.set(x, from, 0)
  lift.physics = 'kinematic'
  world.scene.add(lift)
  world.frame()
  character.place(x, from + HALF, 0)
  for (let n = 0; n < SETTLE; n++) world.frame(undefined, undefined, control)
  const seconds = unevenFrames(mean)
  let t = 0,
    worst = 0
  for (let n = 0; n < RUN; n++) {
    const delta = seconds()
    t += delta
    const pose = () => void (lift.position.y = MOVES[move](from, t))
    world.frame(delta, late ? pose : undefined, () => {
      control()
      if (!late) pose()
    })
    // What the frame draws: the lift's node, the character's feet.
    if (n >= SETTING_OFF) worst = Math.max(worst, Math.abs(feet[1] - (lift.position.y + HALF)))
  }
  assert.ok(character.onGround, 'the character stands on the lift')
  world.scene.remove(lift)
  return worst
}

for (const mean of [1 / 60, 1 / 30])
  for (const late of [true, false]) {
    const how = `frames of ${Math.round(1 / mean)} Hz, the lift moved ${late ? 'after' : 'before'} the commands`
    test(`a character on a lift going up or down at a steady speed is drawn on it: ${how}`, () => {
      for (const move of ['rising', 'falling'] as const) {
        const gap = largestGap(move, mean, late)
        assert.ok(gap < ROUNDING, `${move}: the feet stand ${gap.toFixed(5)} m off the lift`)
      }
    })
    test(`a character on a swinging lift is drawn on it, short of the swing's turn over a frame: ${how}`, () => {
      // The frame draws the lift where the page puts it once the character is drawn: carried on
      // along its last move, its pace's change over that move and the frame is all that is off.
      const frame = mean * (1 + FRAME_JITTER)
      const gap = largestGap('swinging', mean, late)
      const bound = ACCELERATION * 1.5 * frame * frame
      assert.ok(
        gap < bound,
        `the feet stand ${gap.toFixed(5)} m off the lift (${bound.toFixed(5)})`,
      )
    })
  }
