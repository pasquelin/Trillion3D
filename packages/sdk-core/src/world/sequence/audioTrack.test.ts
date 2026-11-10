import test from 'node:test'
import assert from 'node:assert/strict'
// An audio track driving its voices as Unreal's audio system: started where the head stands in the
// section, sought after a jump or past half a second of drift — the head's seconds against the
// voice's clock's, never its pitch —, silenced outside it, when paused and backwards; its volume
// eased and curved, its pitch curved, each written only when it changes.
import { linear, sequenceOf } from './sequence.fixture.ts'
import type { AudioSection, SequenceSoundVoice } from './sequenceTypes.ts'

/** A voice that records what it is asked; without a clock, never resynced. */
function voice() {
  const calls: string[] = []
  let volumeWrites = 0
  let volume = 1
  const v = {
    calls,
    clock: undefined as number | undefined,
    pitch: 1,
    get volume() {
      return volume
    },
    set volume(value: number) {
      volumeWrites++
      volume = value
    },
    get volumeWrites() {
      return volumeWrites
    },
    play: (offset: number) => calls.push(`play ${offset}`),
    stop: () => calls.push('stop'),
    seek: (offset: number) => calls.push(`seek ${offset}`),
  }
  return v satisfies SequenceSoundVoice
}
const track = (section: Partial<AudioSection> & { voice: SequenceSoundVoice }) => ({
  kind: 'audio' as const,
  sections: [{ start: 1, end: 3, ...section }],
})

test('a sound starts where the head stands in it, offset added, and stops when the head leaves', () => {
  const v = voice()
  const sequence = sequenceOf(4, [track({ voice: v, offset: 0.5 })])
  sequence.play()
  sequence.update(0.5)
  assert.deepEqual(v.calls, [], 'silent before its section')
  sequence.update(1)
  assert.deepEqual(v.calls, ['play 1'], 'half a second in, half a second of offset')
  sequence.update(0.5)
  assert.deepEqual(v.calls, ['play 1'], 'playing on, nothing asked')
  sequence.update(1.5)
  assert.deepEqual(v.calls, ['play 1', 'stop'])
})

test('a jump seeks the sound; a pause and backwards silence it', () => {
  const v = voice()
  const sequence = sequenceOf(4, [track({ voice: v })])
  sequence.seek(1.5)
  assert.deepEqual(v.calls, [], 'a paused head is silent')
  sequence.play()
  sequence.update(0)
  sequence.seek(2.5)
  assert.deepEqual(v.calls, ['play 0.5', 'seek 1.5'])
  sequence.pause()
  assert.deepEqual(v.calls.at(-1), 'stop')
  sequence.playReverse()
  sequence.update(0.25)
  assert.deepEqual(v.calls.at(-1), 'stop', 'never heard backwards')
  const played = (v.calls as string[]).filter((call) => call.startsWith('play'))
  assert.equal(played.length, 1)
})

test('the head half a second off its voice’s clock since the play or seek seeks again; a loop never', () => {
  const v = voice()
  v.clock = 10
  const sequence = sequenceOf(4, [track({ voice: v })])
  sequence.play()
  sequence.update(1.25)
  v.clock = 10.2
  sequence.update(0.25)
  sequence.update(0.25)
  assert.deepEqual(v.calls, ['play 0.25'], 'the clock stalled 0.3 s: within half a second')
  sequence.update(0.25)
  assert.deepEqual(v.calls, ['play 0.25', 'seek 1'], 'stalled 0.55 s')
  v.clock = 10.7
  sequence.update(0.5)
  assert.deepEqual(v.calls, ['play 0.25', 'seek 1'], 'measured from the seek')
  const looped = voice()
  looped.clock = 0
  const loops = sequenceOf(4, [track({ voice: looped, loop: true })])
  loops.play()
  loops.update(1.5)
  loops.update(1)
  assert.deepEqual(looped.calls, ['play 0.5'])
})

test('a pitch curve never reads as a drift: the sound runs ahead, the clock keeps the head’s pace', () => {
  const v = Object.assign(voice(), { clock: 0, time: 0 })
  const sequence = sequenceOf(4, [track({ voice: v, pitch: linear([1, 1.5], [3, 1.5]) })])
  sequence.play()
  sequence.update(1)
  for (let frame = 0; frame < 7; frame++) {
    v.clock += 0.25
    v.time = 1.5 * v.clock
    sequence.update(0.25)
  }
  assert.deepEqual(v.calls, ['play 0'], 'played on, never sought')
})

test('the volume is its curve times its ease; the pitch its curve', () => {
  const v = voice()
  const sequence = sequenceOf(4, [
    track({ voice: v, easeIn: 1, volume: linear([1, 2], [3, 2]), pitch: linear([1, 1], [3, 2]) }),
  ])
  sequence.play()
  sequence.update(1.5)
  assert.equal(v.volume, 1, 'half eased in, at twice its volume')
  assert.equal(v.pitch, 1.25)
  sequence.update(1)
  assert.equal(v.volume, 2)
  const writes = v.volumeWrites
  sequence.update(0.25)
  assert.equal(v.volumeWrites, writes, 'a still volume is not written again')
  assert.throws(() => sequenceOf(4, [track({ voice: {} as never })]), { code: 'INVALID_SEQUENCE' })
})

test('a stop silences every sound', () => {
  const v = voice()
  const sequence = sequenceOf(4, [track({ voice: v })])
  sequence.seek(2)
  sequence.play()
  sequence.update(0)
  sequence.stop()
  assert.deepEqual(v.calls, ['play 1', 'stop'])
})
