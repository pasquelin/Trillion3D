// The scenario `chase`: a game's car driven through its city as a player drives it — the site's car
// chase (`a-coastal-city`) the first. Its menu's Play (the canvas takes the mouse), a key that
// skips its opening film and hands the car over, a wait unmeasured while the car is set down on
// its road behind the chase camera; then twenty seconds measured, W held all along: away from the
// start, a weave from lane to lane — a short steer one way then the other, every two seconds —, and
// a stop. Frames are the display's (`REFRESH_MS`, 120 a second).
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { RecordedEvent, Scenario } from './scenario.ts'

/** Frames a second of the bench's display. */
const HZ = 120
/** One lane change: frames steered one way, then as many the other. */
const STEER = HZ / 4
/** The frames between two lane changes. */
const EVERY = 2 * HZ

/** A key pressed at `frame` and let go `held` frames later. */
const tap = (code: string, key: string, frame: number, held: number): RecordedEvent[] => [
  { frame, type: 'keydown', code, key },
  { frame: frame + held, type: 'keyup', code, key },
]

/** The lane changes over `frames` frames: left then right, then right then left, by turns. */
export function weave(frames: number): RecordedEvent[] {
  const events: RecordedEvent[] = []
  for (let k = 0, at = EVERY / 2; at + 2 * STEER < frames; k++, at += EVERY) {
    const [first, second] = k % 2 ? ['KeyD', 'KeyA'] : ['KeyA', 'KeyD']
    appendAll(events, tap(first, first.slice(3).toLowerCase(), at, STEER))
    appendAll(events, tap(second, second.slice(3).toLowerCase(), at + STEER, STEER))
  }
  return events
}

const WEAVE = 14 * HZ

export const CHASE_SCENARIO: Scenario = {
  name: 'chase',
  segments: [
    // The menu's Play: the game runs, its opening film is made and plays.
    { name: 'play', frames: HZ / 2, measure: false, lock: true },
    // Any key skips the film: the car is set down on its road and handed to the chase camera.
    {
      name: 'skip film',
      frames: 6 * HZ,
      measure: false,
      events: tap('Enter', 'Enter', 0, 1),
    },
    { name: 'accelerate', frames: 4 * HZ, hold: ['KeyW'] },
    { name: 'weave', frames: WEAVE, hold: ['KeyW'], events: weave(WEAVE), capture: true },
    { name: 'brake', frames: 2 * HZ, hold: ['KeyS'] },
  ],
}
