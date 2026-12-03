import test from 'node:test'
import assert from 'node:assert/strict'
// A throw while the listeners' calls are held — a listener's own, or a page's setter or event read
// on the way —: it reaches the page, what was held and not yet told is dropped untold (`drop`), the
// hold is given back (`hold`), nothing is left held, and the next update tells what it passes, a
// window heard open closed once. Inside an update, one made while the rich update was on its way, a stop
// of all, a scrub, a seek, and a graph's update and forced state.
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { SWING, clip, heard } from './mixerEvents.fixture.ts'
import { onItsWay } from './mixerSeek.fixture.ts'
import { told as queue } from './mixerLog.ts'
import { createGraph } from './graph/animationGraph.ts'

const THREW = /a page’s listener threw/
const threw = () => {
  throw new Error('a page’s listener threw')
}

/** `heard`'s action, its `onEvent` throwing once told `name`. */
function throwingAt(name: string, events = SWING) {
  const world = heard(events),
    told = world.action.onEvent!
  world.action.onEvent = (event, action) => {
    told(event, action)
    if (event === name) threw()
  }
  return world
}

test('a listener that throws in an update: the rest of it dropped, the hold given back, the next told', () => {
  installRich()
  const tap = { name: 'tap', time: 0.5 },
    tip = { name: 'tip', time: 0.55 }
  const { mixer, action, told } = throwingAt('tap', [...SWING, tap, tip])
  action.play()
  mixer.update(0.3)
  assert.throws(() => mixer.update(0.3), THREW)
  assert.equal(queue.count, 0, 'nothing left held')
  mixer.update(0.3)
  assert.deepEqual(
    told,
    ['swing', 'tap', '/swing'],
    "'tip' dropped, the window heard open closed once",
  )
  mixer.update(0.4)
  action.stop()
  assert.deepEqual(
    told.slice(3),
    ['loop', 'swing', '/swing'],
    "the next update told, a stop's close at once",
  )
})

test('a listener that throws as an update made while the rich update was on its way is told', () => {
  onItsWay()
  const events = [
    { name: 'tap', time: 0.1 },
    { name: 'tip', time: 0.2 },
    { name: 'tock', time: 0.6 },
  ]
  const { mixer, action, told } = throwingAt('tap', events)
  action.play()
  mixer.update(0.3)
  installRich()
  assert.throws(() => mixer.update(0.1), THREW)
  assert.equal(queue.count, 0)
  mixer.update(0.4)
  assert.deepEqual(told, ['tap', 'tock'], "'tip' dropped, the next update told")
})

test('a stop of all: a close listener that throws drops the closes after it; a walk that throws, those held', () => {
  installRich()
  const mixer = new Mixer(new Object3D()),
    told: string[] = [],
    events = SWING.map((event) => ({ ...event }))
  const [a, b] = [clip(SWING, 'a'), clip(events, 'b')].map((made) => {
    const action = mixer.clipAction(made)
    action.onEventEnd = () => told.push(`/${made.name}`)
    return action.play()
  })
  mixer.update(0.5)
  a.onEventEnd = () => {
    told.push('/a')
    threw()
  }
  assert.throws(() => mixer.stopAll(), THREW)
  assert.deepEqual([told, queue.count], [['/a'], 0], "b's close dropped, nothing left held")
  // A page's event that throws once read, read as `b`'s close is held, after `a`'s.
  a.onEventEnd = b.onEventEnd = (name) => told.push(`/${name}`)
  for (const action of [a, b]) action.play()
  mixer.update(0.5)
  Object.defineProperty(events, 0, { get: threw })
  assert.throws(() => mixer.stopAll(), THREW)
  assert.deepEqual([told, queue.count], [['/a'], 0], "a's close, held, dropped untold")
  a.play()
  mixer.update(0.5)
  a.stop()
  assert.deepEqual(told, ['/a', '/swing'], "the hold given back: a stop's close told at once")
})

test('a scrub: a close listener that throws drops the closes after it; a pose that throws, those held', () => {
  installRich()
  const first = heard(),
    second = heard()
  for (const { mixer, action } of [first, second]) {
    action.play()
    mixer.update(0.5)
  }
  first.action.onEventEnd = threw
  assert.throws(() => first.mixer.evaluate(0.9), THREW)
  assert.deepEqual([first.action.time, queue.count], [0.9, 0], 'posed, then thrown')
  const { root, mixer, action, told } = second
  // A page's own property of the node's render order, over the node's accessor.
  Object.defineProperty(root, 'renderOrder', { configurable: true, get: () => 0, set: threw })
  assert.throws(() => mixer.evaluate(0.9), THREW)
  assert.deepEqual([told, queue.count], [['swing'], 0], 'its close, held, dropped untold')
  // Taken off: the node's accessor stands again.
  Reflect.deleteProperty(root, 'renderOrder')
  action.time = 0
  mixer.update(0.5)
  action.stop()
  assert.deepEqual(told, ['swing', 'swing', '/swing'], 'the next update told, a stop at once')
})

test('a seek whose close listener throws stands where it was put, nothing left held', () => {
  installRich()
  const { mixer, action, told } = heard()
  action.play()
  mixer.update(0.5)
  const closed = action.onEventEnd!
  action.onEventEnd = (name, from) => {
    closed(name, from)
    threw()
  }
  assert.throws(() => action.seek(0.9), THREW)
  assert.deepEqual([told, queue.count, action.time], [['swing', '/swing'], 0, 0.9])
  action.onEventEnd = closed
  mixer.update(0.4)
  assert.deepEqual(told.slice(2), ['loop', 'swing'], 'the next update told')
})

test("a graph's listener that throws: an event's drops the state entered after it, a forced state's leaves it entered", () => {
  installRich()
  const mixer = new Mixer(new Object3D()),
    told: string[] = []
  const graph = createGraph(mixer, {
    parameters: { go: false },
    states: {
      idle: { clip: clip([{ name: 'w', time: 0.1, duration: 0.8 }], 'idle') },
      walk: { clip: clip([{ name: 'step', time: 0 }], 'walk') },
    },
    transitions: [{ from: 'idle', to: 'walk', when: [{ param: 'go', op: '==', value: 1 }] }],
  })
  graph.onEvent = (event, state) => {
    told.push(`${event}@${state}`)
    if (event === 'step') threw()
  }
  graph.onEventEnd = (event, state) => told.push(`/${event}@${state}`)
  graph.onEnter = (state, from) => told.push(`${from}>${state}`)
  mixer.update(0.3)
  graph.set('go', true)
  assert.throws(() => mixer.update(0.1), THREW)
  assert.deepEqual([told, queue.count], [['w@idle', 'step@walk'], 0], "'idle>walk' dropped")
  mixer.update(0.3)
  assert.deepEqual(
    told.slice(2),
    ['/w@idle'],
    'the next update told: idle left, its window closed once',
  )
  graph.onEnter = threw
  assert.throws(() => graph.setState('idle'), THREW)
  assert.deepEqual([graph.state, queue.count], ['idle', 0])
})
