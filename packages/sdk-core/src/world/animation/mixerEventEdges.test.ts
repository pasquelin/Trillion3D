import test from 'node:test'
import assert from 'node:assert/strict'
// The edges of a clock's walk: a seek closes no window of another action paused — its mixer's next
// update does (`ordered`) —; a once action played backward tells the event at its start as its
// clock arrives there, as one played forward tells the one at its end; one update's move past a
// thousand laps tells its first 999 and the one it lands in, as Unreal gathers a move's notifies
// over a thousand laps at most, made live or while the rich update was on its way, a stretch the
// log joined bounded to a thousand laps for each update it holds (`mixerLogCap` tells every lap of
// updates of a frame each); an infinite one walks none; the room the listeners' calls took is kept
// while the dispatches hold as much, and given back once they hold a quarter of it no more.
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { SWING, clip, heard } from './mixerEvents.fixture.ts'
import { onItsWay } from './mixerSeek.fixture.ts'
import { told as queue } from './mixerLog.ts'

/** Five instants of a one-second clip, from 0.1 s to 0.5 s. */
const FIVE = [0.1, 0.2, 0.3, 0.4, 0.5].map((time, k) => ({ name: `e${k}`, time }))

/** What `told` holds after a move of 100 000 laps and three quarters: its first 999 laps, each its
 *  five events and its end, then the lap it lands in. */
function hitched(told: string[]) {
  const laps = told.filter((name) => name === 'loop').length
  assert.deepEqual([laps, told.length], [999, 999 * 6 + 5], 'each lap its five events and its end')
  assert.deepEqual(told.slice(-6), ['loop', 'e0', 'e1', 'e2', 'e3', 'e4'], 'the lap it lands in')
}

test("a seek tells no close of another action paused: its mixer's next update does, the sought one as it stands", () => {
  installRich()
  const mixer = new Mixer(new Object3D()),
    told: string[] = []
  const [paused, sought] = ['paused', 'sought'].map((name) => mixer.clipAction(clip(SWING, name)))
  paused.onEventEnd = () =>
    told.push(`/paused, sought ${sought.playingNow ? 'playing' : 'stopped'}`)
  paused.play()
  mixer.update(0.5)
  paused.playingNow = false
  sought.seek(0.5)
  assert.deepEqual(told, [], 'nothing told by the seek')
  mixer.update(0.1)
  assert.deepEqual(told, ['/paused, sought stopped'])
})

test('a once action played backward tells the event at its start as its clock arrives there, once', () => {
  installRich()
  const { mixer, action, told } = heard([{ name: 'start', time: 0 }])
  Object.assign(action, { loop: 'once', time: 1, timeScale: -1 }).play()
  mixer.update(0.5)
  assert.deepEqual(told, [])
  mixer.update(0.75)
  mixer.update(1)
  assert.deepEqual(told, ['start'])
})

test('a move past a thousand laps tells its first 999 and the one it lands in, then gives its room back', () => {
  installRich()
  const { mixer, action, told } = heard(FIVE)
  action.play()
  mixer.update(1e5 + 0.75)
  hitched(told)
  // The room of the burst (18 000 slots) given back once a thousand and more dispatches held none.
  for (let f = 0; f < 2000; f++) mixer.update(0)
  assert.ok(queue.calls.length <= 3 * 4096, `${queue.calls.length} slots kept`)
  mixer.update(Infinity)
  assert.equal(told.length, 999 * 6 + 5, 'an infinite move walks no lap')
})

test('an update past a thousand laps made while the rich update was on its way tells as many once it arrived', () => {
  onItsWay()
  const { mixer, action, told } = heard(FIVE)
  action.play()
  mixer.update(1e5 + 0.75)
  installRich()
  mixer.update(0)
  hitched(told)
})

test('the room a frame of many listened actions holds is kept for the next frame, never made again', () => {
  installRich()
  const mixer = new Mixer(new Object3D()),
    three = FIVE.slice(0, 3)
  for (let a = 0; a < 1500; a++) {
    const action = mixer.clipAction(clip(three, `c${a}`))
    action.onEvent = () => {}
    action.play()
  }
  // 1 500 actions telling three events an update: 13 500 slots, past the 12 288 always kept.
  mixer.update(0.5)
  const room = queue.calls.length
  assert.ok(room >= 13_500, `${room} slots after the first frame`)
  mixer.update(1)
  assert.equal(queue.calls.length, room, 'the same room the second frame')
})
