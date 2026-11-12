// A clip's events as an action tells them, for the events' tests (`mixerEvents.test.ts`) and the
// windows' (`mixerEventWindows.test.ts`, `mixerEventOverlap.test.ts`, `mixerEventMoves.test.ts`).
import assert from 'node:assert/strict'
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import type { ClipEvent } from './clip.ts'

/** A clip of one second named `name` moving the root's render order, its events as given. */
export const clip = (events: ClipEvent[], name = 'swing') =>
  animation.clip(name, 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 40])], { events })

/** A window from 0.25 s to 0.75 s. */
export const SWING: ClipEvent[] = [{ name: 'swing', time: 0.25, duration: 0.5 }]

/** An action of `events`' clip on a fresh root, and what it told, each listener handed the action:
 *  an opening or an instant by its name, a close as `/name`, a lap and an end. */
export function heard(events: ClipEvent[] = SWING) {
  const root = new Object3D(),
    mixer = new Mixer(root),
    action = mixer.clipAction(clip(events)),
    told: string[] = []
  action.onEvent = (name, from) => {
    assert.equal(from, action)
    told.push(name)
  }
  action.onEventEnd = (name, from) => {
    assert.equal(from, action)
    told.push(`/${name}`)
  }
  action.onLoop = () => told.push('loop')
  action.onFinished = () => told.push('end')
  return { root, mixer, action, told }
}
