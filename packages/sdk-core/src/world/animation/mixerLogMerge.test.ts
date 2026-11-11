import test from 'node:test'
import assert from 'node:assert/strict'
// The pairs a log left waiting for the rich update merges past 256 groups (`mixerLog.ts`'s
// `halve`), each group with the next of its kind: an update's keeps each action's records in turn,
// a stretch joined to the one it goes on from at the same layer — never across a time written, a
// layer changed, an end or a fade out's end — at the mean of their weights; a seek's poses the
// later one's actions and the earlier one's others; a group left alone keeps its place, last.
import { animation } from './family.ts'
import { Mixer, type Action } from './mixer.ts'
import { FROM, TO, WEIGHT, groupEnd, logOf, numberAt } from './mixerLog.ts'
import { Object3D } from '../object/object3d.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { groupsOf, onItsWay } from './mixerSeek.fixture.ts'

const clip = animation.clip('c', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 10])])

/** A mixer of a root of its own, the rich update on its way, and an action of `clip` for each of
 *  `names`, listening to its events; the name of each action. */
function mixerOf(...names: string[]) {
  onItsWay()
  const mixer = new Mixer(new Object3D()),
    actions = names.map((name) =>
      Object.assign(mixer.clipAction(clip, { instance: name }), { onEvent: () => undefined }),
    )
  return { mixer, actions, names: new Map(actions.map((action, i) => [action, names[i]])) }
}

/** The names of the actions of the group `head` heads in `mixer`'s log, record by record. */
function groupOf(mixer: Mixer, names: Map<Action, string>, head: number) {
  const log = logOf(mixer)!
  return log.actions.slice(head + 1, groupEnd(log, head)).map((action) => names.get(action!))
}

test("a merged pair of updates keeps each action's records in turn, a stretch joined to the one it goes on from at the same layer, their weights to their mean; a time written, a layer changed, an end or a fade out's end keeps them apart", () => {
  const { mixer, actions, names } = mixerOf('jump', 'layer', 'end', 'fade', 'weigh'),
    [jump, layer, end, fade, weigh] = actions
  Object.assign(end, { loop: 'once', time: 0.75 })
  Object.assign(fade, { time: 0.25, timeScale: -1, onFinished: () => undefined })
  for (const action of actions) action.play()
  mixer.update(0.25)
  jump.time = 0.5
  layer.layer = 1
  end.play()
  fade.fadeOut(0)
  weigh.weight = 0.5
  for (let f = 0; f < 255; f++) mixer.update(0.25)
  assert.equal(groupsOf(mixer), 129, '128 pairs, the last update alone')
  assert.deepEqual(groupOf(mixer, names, 0), [
    'jump',
    'jump',
    'layer',
    'layer',
    'end',
    'end',
    'fade',
    'fade',
    'weigh',
  ])
  const log = logOf(mixer)!,
    weighed = [FROM, TO, WEIGHT].map((field) => numberAt(log, 9, field))
  assert.deepEqual(weighed, [0, 0.5, 0.75], 'its two stretches one, at their mean weight')
})

test("a merged pair of seeks poses the later one's actions and the earlier one's others, each group merged with the next of its kind; a seek left alone keeps its place, last", () => {
  const { mixer, actions, names } = mixerOf('over', 'base', 'other'),
    [over, base, other] = actions
  over.layer = 1
  other.layer = 1
  base.play()
  for (let k = 0; k <= 128; k++) {
    const seeking = k % 2 ? other : over
    seeking.seek(k / 1000)
    if (k < 128) mixer.update(0.01)
  }
  assert.equal(groupsOf(mixer), 129, '64 pairs of seeks and 64 of updates, the last seek alone')
  const log = logOf(mixer)!,
    second = groupEnd(log, 0)
  assert.deepEqual(groupOf(mixer, names, 0), ['base', 'other', 'over'], 'the later seek first')
  assert.deepEqual(groupOf(mixer, names, second), ['base'], 'two updates of the base, joined')
  near([numberAt(log, second + 1, FROM), numberAt(log, second + 1, TO)], [0, 0.02], 'its stretch')
  let last = 0
  for (let head = 0; head < log.actions.length; head = groupEnd(log, head)) last = head
  assert.deepEqual(groupOf(mixer, names, last), ['over', 'base'], 'the last seek alone, last')
})
