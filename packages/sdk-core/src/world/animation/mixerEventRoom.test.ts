import test from 'node:test'
import assert from 'node:assert/strict'
// The room a burst of the listeners' calls took is given back once the frames hold a quarter of it
// no more, though no mixer plays: a world's frame with no mixer playing walks none and still ends a
// frame of those calls (`advanceMixers`, `easeTold`). Alone in its file: no other test's mixer
// plays there.
import { advanceMixers } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { heard } from './mixerEvents.fixture.ts'
import { told as queue } from './mixerLog.ts'

/** Five instants a lap, at 0.1 s, 0.2 s … 0.5 s. */
const INSTANTS = Array.from({ length: 5 }, (_, k) => ({ name: `i${k}`, time: (k + 1) / 10 }))

test("a burst's room is given back once a thousand frames and more held none, though every mixer stopped", () => {
  installRich()
  const { mixer, action } = heard(INSTANTS)
  action.play()
  // A move of 100 000 laps: its first 999 told, five instants and a lap each, 18 000 slots.
  mixer.update(1e5 + 0.75)
  assert.ok(queue.calls.length > 3 * 4096, `${queue.calls.length} slots after the burst`)
  mixer.stopAll()
  const scene = new Object3D()
  for (let f = 0; f < 2000; f++) advanceMixers(scene, 0.01)
  assert.ok(queue.calls.length <= 3 * 4096, `${queue.calls.length} slots kept`)
})
