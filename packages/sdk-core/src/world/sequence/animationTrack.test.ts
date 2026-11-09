import test from 'node:test'
import assert from 'node:assert/strict'
// A skeletal animation track on a mixer, as Unreal's section maps the head to its clip: offsets cut,
// first lap offset, speed, looped or held, reversed; weighted by its ease and its weight curve, on
// a layer over the model's own animation; still actions whose time it writes; its completion.
import { animation } from '../animation/family.ts'
import { linear, sequenceOf } from './sequence.fixture.ts'
import type {
  AnimationSection,
  AnimationTrack,
  SequenceAction,
  SequenceMixer,
} from './sequenceTypes.ts'

/** A mixer recording its actions, one per section (`instance`). */
function mixer() {
  const actions = new Map<unknown, SequenceAction & { plays: number }>()
  const fake: SequenceMixer = {
    clipAction(clip, { instance }) {
      const action = {
        layer: 0,
        time: -1,
        weight: -1,
        timeScale: 1,
        loop: 'repeat',
        plays: 0,
      } as SequenceAction & { plays: number }
      action.play = () => (action.plays++, (playing.add(action), action))
      action.stop = () => (playing.delete(action), action)
      actions.set(instance, action)
      return action
    },
  }
  const playing = new Set<SequenceAction>()
  return { fake, actions, playing }
}
const clip = animation.clip('walk', 4, [])
const track = (
  m: SequenceMixer,
  sections: Partial<AnimationSection>[],
  rest: Partial<AnimationTrack> = {},
): AnimationTrack => ({
  kind: 'animation',
  mixer: m,
  sections: sections.map((section) => ({ clip, start: 0, end: 4, ...section })),
  ...rest,
})
const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${what}: ${actual} ≠ ${expected}`)

test('each section has its own still action on the track layer, played while the head is in it', () => {
  const m = mixer()
  const first: Partial<AnimationSection> = { start: 1, end: 3 }
  const sequence = sequenceOf(5, [track(m.fake, [first], { layer: 7 })])
  const action = [...m.actions.values()][0]
  assert.deepEqual([action.layer, action.timeScale, action.loop], [7, 0, 'once'])
  sequence.seek(0.5)
  assert.equal(m.playing.size, 0, 'before its section, the model plays its own animation')
  sequence.seek(2)
  assert.ok(m.playing.has(action))
  near(action.time, 1, 'a second into the section')
  assert.equal(action.weight, 1)
  sequence.seek(3)
  assert.equal(m.playing.size, 0, 'its end is the next section start: half open')
})

test('the head maps to the clip: offsets cut it, the first lap starts in, speed, loop, hold, reverse', () => {
  const m = mixer()
  const cut = { startOffset: 1, endOffset: 1, playRate: 2 }
  const sections: Partial<AnimationSection>[] = [
    { ...cut, start: 0, end: 4, firstLoopStartOffset: 0.5 },
    { ...cut, start: 0, end: 4, loop: false },
    { ...cut, start: 0, end: 4, reverse: true, loop: false },
  ]
  const sequence = sequenceOf(4, [track(m.fake, sections)])
  const [looped, held, reversed] = [...m.actions.values()]
  sequence.seek(0.5)
  near(looped.time, 1 + 1.5, 'cut start, first lap offset, twice as fast')
  sequence.seek(1)
  near(looped.time, 1 + 0.5, 'past the cut clip of two seconds, round again')
  near(held.time, 3, 'held at the cut end')
  near(reversed.time, 1, 'reversed, at the cut start')
  sequence.seek(0.25)
  near(reversed.time, 2.5, 'reversed, half a second from the cut end')
})

test('a section eases in and out and takes its weight curve; two sections cross over', () => {
  const m = mixer()
  const sequence = sequenceOf(4, [
    track(m.fake, [
      { start: 0, end: 2, easeOut: 1 },
      { start: 1, end: 4, easeIn: 1, weight: linear([1, 1], [4, 0.5]) },
    ]),
  ])
  const [out, into] = [...m.actions.values()]
  sequence.seek(1.5)
  near(out.weight, 0.5, 'half eased out')
  near(into.weight, 0.5 * (1 - (0.5 / 3) * 0.5), 'half eased in, times its curve')
  sequence.seek(2.5)
  assert.equal(m.playing.has(out), false)
  near(into.weight, 1 - 1.5 / 6, 'its curve alone')
  assert.throws(() => sequenceOf(4, [track(m.fake, [{ playRate: 0 }])]), {
    code: 'INVALID_SEQUENCE',
  })
})

test('the end holds the last frame of a section ending there; completion restores or keeps', () => {
  const restoring = mixer(),
    keeping = mixer()
  const sequence = sequenceOf(4, [
    track(restoring.fake, [{ start: 2, end: 4 }]),
    track(keeping.fake, [{ start: 2, end: 4 }], { completion: 'keep' }),
  ])
  sequence.seek(4)
  assert.equal(restoring.playing.size, 1, 'the last frame of the sequence holds')
  near([...restoring.actions.values()][0].time, 2, 'at the section end')
  sequence.stop()
  assert.equal(restoring.playing.size, 0, 'Restore State gives the model its own animation')
  assert.equal(keeping.playing.size, 1, 'Keep State holds the pose')
})
