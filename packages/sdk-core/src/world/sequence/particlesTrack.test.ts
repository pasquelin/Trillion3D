import test from 'node:test'
import assert from 'node:assert/strict'
// A particles track drives its effect as Unreal's Niagara System track: cleared and stopped before
// its section, started again at its start, stopped past its end — or cleared, or left —; its age
// on the world's time, or set by the head: paused, stepped to the head, restarted on a jump back.
import { sequenceOf } from './sequence.fixture.ts'
import type { ParticlesTrack, SequenceParticleEffect } from './particlesTrack.ts'

/** An effect that records what it is asked, an advance by its seconds rounded to a thousandth. */
function effect() {
  const calls: string[] = []
  const e: SequenceParticleEffect = {
    update: (patch) =>
      calls.push(
        Object.entries(patch)
          .map(([name, value]) => `${name} ${value}`)
          .join(', '),
      ),
    restart: () => calls.push('restart'),
    advance: (seconds) => calls.push(`advance ${Math.round(seconds * 1000) / 1000}`),
  }
  return { calls, effect: e }
}
const track = (e: SequenceParticleEffect, more: Partial<ParticlesTrack> = {}): ParticlesTrack => ({
  kind: 'particles',
  effect: e,
  start: 1,
  end: 3,
  ...more,
})

test('an effect is cleared before its section, started at its start, and stops spawning past its end', () => {
  const { calls, effect: e } = effect()
  const sequence = sequenceOf(4, [track(e)])
  sequence.play()
  sequence.update(0.5)
  assert.deepEqual(calls.splice(0), ['restart', 'active false'], 'before: cleared, no rate')
  sequence.update(0.5)
  assert.deepEqual(calls.splice(0), ['restart', 'active true'], 'at its start: from its beginning')
  sequence.update(1)
  assert.deepEqual(calls.splice(0), [], 'inside: the world’s time moves it')
  sequence.update(1.5)
  assert.deepEqual(calls.splice(0), ['active false'], 'past its end: it spawns no more')
  sequence.seek(2)
  assert.deepEqual(calls.splice(0), ['active true'], 'back inside from past it: spawning again')
})

test('past its end an effect is cleared, or left running, as its end behaviour says', () => {
  for (const [endBehavior, want] of [
    ['clear', ['restart', 'active false']],
    ['none', []],
  ] as const) {
    const { calls, effect: e } = effect()
    const sequence = sequenceOf(4, [track(e, { endBehavior })])
    sequence.seek(2)
    calls.length = 0
    sequence.seek(3.5)
    assert.deepEqual(calls, want, endBehavior)
  }
})

test('a head that sets the age pauses the effect, steps it to the head, and replays it from its start on a jump back', () => {
  const { calls, effect: e } = effect()
  const sequence = sequenceOf(4, [track(e, { ageUpdate: 'desiredAge' })])
  sequence.seek(1.5)
  assert.deepEqual(calls.splice(0), ['paused true', 'restart', 'active true', 'advance 0.5'])
  sequence.seek(2.25)
  assert.deepEqual(calls.splice(0), ['advance 0.75'], 'forward: the seconds between')
  sequence.seek(1.25)
  assert.deepEqual(calls.splice(0), ['restart', 'advance 0.25'], 'back: replayed from its start')
  sequence.seek(3.5)
  assert.deepEqual(
    calls.splice(0),
    ['active false', 'advance 2.25'],
    'its age set past its end too',
  )
  sequence.stop()
  assert.deepEqual(calls.splice(0), ['paused false'], 'given back to the world’s time')
})

test('emptied under a head that sets its age — its module started again, the page’s restart —, it is stepped back to the head’s age', () => {
  const { calls, effect: e } = effect()
  // An effect that tells its restarts, as the engine's handle does.
  const told = {
    ...e,
    restarts: 0,
    restart() {
      this.restarts++
      e.restart()
    },
  }
  const sequence = sequenceOf(4, [track(told, { ageUpdate: 'desiredAge' })])
  sequence.seek(1.5)
  calls.length = 0
  told.restarts++ // its pool emptied by its module's start
  sequence.seek(2)
  assert.deepEqual(calls.splice(0), ['advance 1'], 'from its beginning to the head’s age')
  sequence.seek(2.25)
  assert.deepEqual(calls.splice(0), ['advance 0.25'], 'then on, as before')
  told.restart() // the page's own
  calls.length = 0
  sequence.seek(2.5)
  assert.deepEqual(calls.splice(0), ['advance 1.5'], 'brought back to the head’s age')
  sequence.seek(1.25)
  assert.deepEqual(calls.splice(0), ['restart', 'advance 0.25'], 'its own jump back as before')
  sequence.seek(1.5)
  assert.deepEqual(calls.splice(0), ['advance 0.25'], 'its own restart no news to it')
})

test('a particles track is refused by name without an effect, with a backwards span or an unknown behaviour', () => {
  const { effect: e } = effect()
  for (const bad of [
    { effect: {} as SequenceParticleEffect },
    { start: 3, end: 1 },
    { endBehavior: 'stop' as 'none' },
    { ageUpdate: 'seek' as 'tick' },
  ])
    assert.throws(() => sequenceOf(4, [track(e, bad)]), /^EngineError: Sequence: track 0/)
})
