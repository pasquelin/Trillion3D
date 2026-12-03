import test from 'node:test'
import assert from 'node:assert/strict'
// An event track told as the head sweeps it: each key once per pass, `(previous, current]`
// forwards and `[current, previous)` backwards, the head's own time where playing starts, both
// sides of a lap, nothing on a jump; and its repeaters at every frame within them.
import { linear, sequenceOf } from './sequence.fixture.ts'
import type { EventTrack, Sequence } from './sequenceTypes.ts'

const events = (track: Partial<EventTrack> = {}): EventTrack => ({
  kind: 'event',
  keys: [
    { time: 0, name: 'start' },
    { time: 1, name: 'one', payload: { n: 1 } },
    { time: 1.5, name: 'mid' },
    { time: 2, name: 'end' },
  ],
  ...track,
})
/** The names `sequence` tells, in order. */
function heard(sequence: Sequence) {
  const names: string[] = []
  sequence.onEvent((name) => names.push(name))
  return names
}

test('playing tells each key it passes once, the start too, in order', () => {
  const sequence = sequenceOf(2, [events()])
  const names = heard(sequence)
  const payloads: unknown[] = []
  sequence.onEvent((name, payload, time) => name === 'one' && payloads.push([payload, time]))
  sequence.play()
  sequence.update(0)
  assert.deepEqual(names, ['start'], 'an event on the head where playing starts is told')
  sequence.update(1)
  assert.deepEqual(names, ['start', 'one'], 'the sweep includes where it ends')
  sequence.update(0.25)
  sequence.update(0.25)
  assert.deepEqual(names, ['start', 'one', 'mid'], 'never twice')
  sequence.update(1)
  assert.deepEqual(names, ['start', 'one', 'mid', 'end'])
  assert.deepEqual(payloads, [[{ n: 1 }, 1]], 'the payload as given, with its time')
})

test('playing on from a pause or a play to tells no key twice; from a seek or a stop it does', () => {
  const sequence = sequenceOf(2, [events()])
  const names = heard(sequence)
  sequence.play()
  sequence.update(1)
  sequence.pause()
  sequence.play()
  sequence.update(0.25)
  assert.deepEqual(names, ['start', 'one'], 'the key the pause stood on was told once')
  sequence.pause()
  sequence.playTo(1.5)
  sequence.play()
  sequence.update(0.25)
  assert.deepEqual(names, ['start', 'one', 'mid'], 'the key a play to reached was told once')
  sequence.seek(1)
  sequence.play()
  sequence.update(0.25)
  assert.deepEqual(names, ['start', 'one', 'mid', 'one'], 'a jump: the head is new to its key')
  sequence.stop()
  sequence.play()
  sequence.update(0)
  assert.deepEqual(names.slice(4), ['start'], 'a stop: the run starts again')
  sequence.update(5)
  sequence.play()
  sequence.update(0)
  assert.deepEqual(names.slice(5), ['one', 'mid', 'end', 'start'], 'a play from the end rewinds')
})

test('a lap tells the end of one pass and the start of the next', () => {
  const sequence = sequenceOf(2, [events()], { loopCount: 1 })
  const names = heard(sequence)
  sequence.seek(1.2)
  sequence.play()
  sequence.update(1.2)
  assert.deepEqual(names, ['mid', 'end', 'start'])
})

test('a seek tells nothing; playTo tells what it passes', () => {
  const sequence = sequenceOf(2, [events()])
  const names = heard(sequence)
  sequence.seek(1.75)
  assert.deepEqual(names, [])
  sequence.playTo(0.5)
  assert.deepEqual(names, ['mid', 'one'], 'backwards, in the order passed')
})

test('backwards tells keys in reverse unless the track fires only forwards', () => {
  const both = sequenceOf(2, [events()])
  const names = heard(both)
  both.seek(2)
  both.playReverse()
  both.update(0)
  both.update(1.2)
  assert.deepEqual(names, ['end', 'mid', 'one'])
  const forwardOnly = sequenceOf(2, [events({ fireBackwards: false })])
  const none = heard(forwardOnly)
  forwardOnly.seek(2)
  forwardOnly.playReverse()
  forwardOnly.update(2)
  assert.deepEqual(none, [])
  const backwardOnly = sequenceOf(2, [events({ fireForwards: false })])
  const silent = heard(backwardOnly)
  backwardOnly.play()
  backwardOnly.update(2)
  assert.deepEqual(silent, [])
})

test('a repeater is told at every frame the playing head stands within it', () => {
  const sequence = sequenceOf(3, [
    events({ keys: [], repeaters: [{ start: 1, end: 2, name: 'rain', payload: 4 }] }),
  ])
  const told: number[] = []
  sequence.onEvent((name, payload, time) => told.push(time))
  sequence.play()
  for (let frame = 0; frame < 6; frame++) sequence.update(0.5)
  assert.deepEqual(told, [1, 1.5, 2])
  assert.throws(() => sequenceOf(3, [events({ repeaters: [{ start: 2, end: 1, name: 'x' }] })]), {
    code: 'INVALID_SEQUENCE',
  })
})

test('a listener that moves the head ends the move under way: its own move stands', () => {
  const target = { x: 0 }
  const sequence = sequenceOf(2, [
    events(),
    { kind: 'number', target, property: 'x', channel: linear([0, 0], [2, 20]) },
  ])
  sequence.onEvent((name) => name === 'one' && sequence.seek(0.25))
  sequence.play()
  sequence.update(1.2)
  assert.equal(sequence.time, 0.25, 'the seek of the listener, not the frame end')
  assert.equal(target.x, 2.5)
  sequence.update(-1)
  assert.equal(sequence.time, 0.25, 'a step backwards in time holds the head')
})
