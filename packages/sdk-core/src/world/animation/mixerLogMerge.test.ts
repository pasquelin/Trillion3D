import test from 'node:test'
import assert from 'node:assert/strict'
// What a log left waiting for the rich update does past 256 groups (`mixerLog.ts`'s `fold`): each
// new group folds into the last, an update's stretch joined to the one its action's clock goes on
// from at the same layer, their weights counted by their lengths — a time written, a layer
// changed, an end or a fade out's end put after its action's records instead —, a seek's poses
// joined to their actions' there, the later time kept, the others put after; one whose root bone
// or root move changed keeps a group of its own.
import { animation } from './family.ts'
import { Mixer, type Action } from './mixer.ts'
import { FROM, KIND, POSED, TO, WEIGHT, logOf, numberAt } from './mixerLog.ts'
import { groupEnd } from './mixerRich.ts'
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

/** The head of the last group of `mixer`'s log, and the names of its actions, record by record. */
function lastGroup(mixer: Mixer, names: Map<Action, string>) {
  const log = logOf(mixer)!
  let head = 0
  for (let next = 0; next < log.actions.length; next = groupEnd(log, next)) head = next
  return {
    head,
    names: log.actions.slice(head + 1).map((action) => names.get(action!)),
  }
}

test("past 256 groups an update folds into the last: a stretch joins the one its clock goes on from at the same layer, the same way and as its action stood, weighed by their lengths; a time written, a layer changed, an end, a fade out's end, a clock turned back or a listener set goes after its action's records", () => {
  const { mixer, actions, names } = mixerOf(
      'jump',
      'layer',
      'end',
      'fade',
      'turn',
      'hear',
      'weigh',
    ),
    [jump, layer, end, fade, turn, hear, weigh] = actions
  Object.assign(end, { loop: 'once', onFinished: () => undefined })
  Object.assign(fade, { time: 0.25, timeScale: -1, onFinished: () => undefined })
  for (const action of [jump, layer, fade, turn, hear, weigh]) action.play()
  for (let f = 0; f < 255; f++) mixer.update(0.25)
  Object.assign(end, { time: 0.75 }).play()
  fade.fadeOut(0)
  mixer.update(0.25)
  assert.equal(groupsOf(mixer), 256, 'each update its own group')
  jump.time = 0.5
  layer.layer = 1
  end.play()
  fade.play().fadeOut(0)
  turn.timeScale = -1
  hear.onLoop = () => undefined
  weigh.weight = 0.5
  mixer.update(0.75)
  assert.equal(groupsOf(mixer), 256, 'folded into the last')
  const log = logOf(mixer)!,
    last = lastGroup(mixer, names)
  assert.deepEqual(last.names, [
    'fade',
    'fade',
    'jump',
    'jump',
    'layer',
    'layer',
    'end',
    'end',
    'turn',
    'turn',
    'hear',
    'hear',
    'weigh',
  ])
  const weighed = [FROM, TO, WEIGHT].map((field) => numberAt(log, log.actions.length - 1, field))
  assert.deepEqual(weighed, [63.75, 64.75, 0.625], 'one stretch, its weights by their lengths')
})

test('past 256 groups a seek folds into the last group too: its poses join those of their actions there, the later time kept, the others put after', () => {
  const { mixer, actions, names } = mixerOf('base', 'over', 'other'),
    [base, over, other] = actions
  over.layer = 1
  other.layer = 1
  base.play()
  for (let f = 0; f < 256; f++) mixer.update(0.01)
  over.seek(0.1)
  other.seek(0.2)
  over.seek(0.3)
  mixer.update(0.01)
  assert.equal(groupsOf(mixer), 256, 'folded into the last')
  const log = logOf(mixer)!,
    { head, names: posed } = lastGroup(mixer, names)
  assert.deepEqual(posed, ['base', 'base', 'over', 'other'], 'its stretch, then its pose')
  near([numberAt(log, head + 1, FROM), numberAt(log, head + 1, TO)], [2.55, 2.57], 'joined')
  assert.equal(numberAt(log, head + 3, TO), 0.3, 'the later seek of over')
  assert.equal(numberAt(log, head, KIND), POSED, "the update's group poses the seeks folded in it")
})

test('past 256 groups a clock played backwards joins its stretches backwards: one stretch from the earlier start down to the later end', () => {
  const { mixer, actions } = mixerOf('back')
  Object.assign(actions[0], { time: 100, timeScale: -1 }).play()
  for (let f = 0; f < 257; f++) mixer.update(0.25)
  assert.equal(groupsOf(mixer), 256, 'folded into the last')
  const log = logOf(mixer)!,
    at = log.actions.length - 1
  assert.deepEqual(
    [FROM, TO].map((field) => numberAt(log, at, field)),
    [36.25, 35.75],
  )
})

test('past 256 groups an update folds only into a group that moved the root alike: one after `applyRootMotion` or `rootBone` changed keeps a group of its own, the root moved as it was', () => {
  const { mixer, actions } = mixerOf('base')
  actions[0].play()
  for (let f = 0; f < 256; f++) mixer.update(0.01)
  assert.equal(groupsOf(mixer), 256, 'each update its own group')
  mixer.applyRootMotion = true
  mixer.update(0.01)
  assert.equal(groupsOf(mixer), 257, 'the root moved by its root motion: a group of its own')
  mixer.update(0.01)
  assert.equal(groupsOf(mixer), 257, 'the update after it folded into it')
  mixer.rootBone = 'Hips'
  mixer.update(0.01)
  assert.equal(groupsOf(mixer), 258, 'another root bone: a group of its own')
})

test("a seek of the actions the update before it moved keeps its own group: only a seek's group is replaced by the seek after it", () => {
  const { mixer, actions } = mixerOf('base', 'over'),
    [base, over] = actions
  over.layer = 1
  over.seek(0.5)
  base.play()
  mixer.update(0.25)
  base.seek(0.75)
  assert.equal(groupsOf(mixer), 3, 'the seek a layer waited on, the update, the seek kept after it')
  const log = logOf(mixer)!
  assert.equal(numberAt(log, 3, TO), 0.25, "the update's stretch as its clock went")
  assert.deepEqual(
    [0, 2, 4].map((head) => numberAt(log, head, KIND)),
    [POSED, 0, POSED],
    'what poses',
  )
})

test('a seek of fewer actions than the seek before it keeps its own group: only a seek of the same actions replaces it', () => {
  const { mixer, actions } = mixerOf('over', 'other'),
    [over, other] = actions
  for (const action of actions) Object.assign(action, { layer: 1 }).play()
  over.seek(0.1)
  other.stop()
  over.seek(0.2)
  assert.equal(groupsOf(mixer), 2, 'the seek of both, then the seek of over alone')
})
