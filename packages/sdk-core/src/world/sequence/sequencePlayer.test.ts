import test from 'node:test'
import assert from 'node:assert/strict'
// A sequence's player, as Unreal's `UMovieSceneSequencePlayer`: its head moved by the frames while
// it plays, its laps, its end paused or completed, its tracks' completion, and the world's hook
// that moves only the sequences under its scene.
import { Object3D } from '../object/object3d.ts'
import { advanceSequences, playingSequences } from '../animation/sequenceSteps.ts'
import { createSequence } from './sequenceTracks.ts'
import { counted, linear, sequenceOf } from './sequence.fixture.ts'

const ramp = (target: object, completion?: 'keep' | 'restore') => ({
  kind: 'number' as const,
  target,
  property: 'x',
  channel: linear([0, 0], [2, 20]),
  completion,
})

test('a playing head moves by the seconds times its speed and writes the frame', () => {
  const target = counted()
  const sequence = sequenceOf(2, [ramp(target)], { playRate: 2 })
  assert.equal(sequence.update(0.25), false, 'a paused sequence does not move')
  assert.equal(target.writes, 0, 'nor write')
  sequence.play()
  assert.equal(sequence.update(0.25), true)
  assert.equal(sequence.time, 0.5)
  assert.equal(target.x, 5)
  sequence.pause()
  sequence.update(1)
  assert.equal(sequence.time, 0.5, 'paused, the head stays')
})

test('a seek writes the frame at once; play from the end starts again from the start', () => {
  const target = counted()
  const sequence = sequenceOf(2, [ramp(target)])
  sequence.seek(1.5)
  assert.equal(target.x, 15)
  sequence.seek(9)
  assert.equal(sequence.time, 2, 'a seek stays within the range')
  sequence.play()
  sequence.update(0.5)
  assert.equal(sequence.time, 0.5)
  assert.equal(target.x, 5)
})

test('the end completes each track: restored values given back, kept values left', () => {
  const restored = counted(-7),
    kept = counted(-7)
  const sequence = sequenceOf(2, [ramp(restored), ramp(kept, 'keep')])
  let finished = 0
  sequence.onFinished(() => finished++)
  sequence.play()
  sequence.update(1)
  assert.equal(restored.x, 10)
  sequence.update(5)
  assert.equal(sequence.playing, false)
  assert.equal(sequence.time, 2, 'the head stays on the end')
  assert.equal(finished, 1)
  assert.equal(restored.x, -7, 'Restore State gives back what was found')
  assert.equal(kept.x, 20, 'Keep State leaves the last frame')
})

test('paused at its end, a sequence keeps every value and is told finished', () => {
  const restored = counted(-7)
  const sequence = sequenceOf(2, [ramp(restored)], { pauseAtEnd: true })
  let finished = 0
  sequence.onFinished(() => finished++)
  sequence.play()
  sequence.update(3)
  assert.equal(finished, 1)
  assert.equal(restored.x, 20)
  sequence.stop()
  assert.equal(restored.x, -7, 'a stop completes it')
  assert.equal(sequence.time, 0, 'and puts the head back at the start')
})

test('laps: the head goes round loopCount times, each told, then ends', () => {
  const target = counted()
  const sequence = sequenceOf(2, [ramp(target, 'keep')], { loopCount: 2 })
  let laps = 0,
    finished = 0
  sequence.onLoop(() => laps++)
  sequence.onFinished(() => finished++)
  sequence.play()
  sequence.update(2.5)
  assert.equal(laps, 1)
  assert.ok(Math.abs(sequence.time - 0.5) < 1e-12)
  sequence.update(5)
  assert.equal(laps, 2, 'one update may go round more than once, each lap told')
  assert.equal(finished, 1)
  assert.equal(sequence.time, 2)
  const forever = sequenceOf(2, [], { loopCount: -1 })
  forever.play()
  forever.update(101)
  assert.equal(forever.playing, true, '−1 loops forever')
  assert.ok(Math.abs(forever.time - 1) < 1e-9)
})

test('playing backwards moves the head down and goes round from the end', () => {
  const target = counted()
  const sequence = sequenceOf(2, [ramp(target, 'keep')], { loopCount: 1 })
  sequence.seek(1)
  sequence.playReverse()
  assert.equal(sequence.reversed, true)
  sequence.update(0.5)
  assert.equal(target.x, 5)
  sequence.update(1)
  assert.equal(sequence.time, 1.5, 'round from the end')
  sequence.update(2)
  assert.equal(sequence.time, 0)
  assert.equal(sequence.playing, false)
})

test('the playback settings are checked', () => {
  const refused = { code: 'INVALID_SEQUENCE' }
  assert.throws(() => sequenceOf(-1, []), refused)
  assert.throws(() => sequenceOf(1, [], { playRate: 0 }), refused)
  assert.throws(() => sequenceOf(1, [], { loopCount: 1.5 }), refused)
  assert.throws(() => sequenceOf(1, [], { loopCount: -2 }), refused)
  assert.throws(() => sequenceOf(1, [{ kind: 'shake' } as never]), refused)
  assert.throws(() => createSequence({} as never, { end: 1, tracks: [] }), refused)
})

test('a world moves only the playing sequences under its scene, and pauses one whose root died', () => {
  const scene = new Object3D(),
    elsewhere = new Object3D(),
    inside = new Object3D()
  scene.add(inside)
  const near = counted(),
    far = counted()
  const here = createSequence(inside, { end: 2, tracks: [ramp(near)] })
  const there = createSequence(elsewhere, { end: 2, tracks: [ramp(far)] })
  assert.equal(advanceSequences(scene, 1), false, 'none plays')
  here.play()
  there.play()
  assert.equal(advanceSequences(scene, 0.5), true)
  assert.equal(near.x, 5)
  assert.equal(far.writes, 0, 'a sequence under another scene is left to its world')
  inside.destroy()
  assert.equal(advanceSequences(scene, 0.5), false)
  assert.equal(here.playing, false, 'its root destroyed, it is paused')
  there.dispose()
  assert.ok(!playingSequences.has(here) && !playingSequences.has(there), 'stopped, both left')
})

test('a sequence asks its world a frame as it plays, plays to, jumps or stops; its frames ask none', () => {
  const root = new Object3D()
  let asked = 0
  root._link = { frame: () => asked++ } as unknown as typeof root._link
  const sequence = createSequence(root, { end: 2, tracks: [ramp(counted())] })
  sequence.play()
  assert.equal(asked, 1, 'a play: an idle world draws on demand')
  sequence.update(0.5)
  assert.equal(asked, 1, 'a frame of its own asks none: its return asks the next')
  sequence.pause()
  sequence.playReverse()
  assert.equal(asked, 2, 'a play backwards')
  sequence.pause()
  sequence.playTo(1.5)
  assert.equal(asked, 3, 'a play to')
  sequence.seek(0.25)
  assert.equal(asked, 4, 'a scrub')
  sequence.stop()
  assert.equal(asked, 5, 'a stop, whose completion gives back what it found')
})

test('two tracks on one property give back what the first found, released last', () => {
  const target = counted(-7)
  const sequence = sequenceOf(2, [ramp(target), { ...ramp(target), channel: linear([0, 1]) }])
  sequence.seek(1)
  assert.equal(target.x, 1, 'the later track writes over the earlier')
  sequence.stop()
  assert.equal(target.x, -7, 'the earlier track, released last, gives back what was found')
})
