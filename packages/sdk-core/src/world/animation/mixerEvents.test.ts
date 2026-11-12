import test from 'node:test'
import assert from 'node:assert/strict'
// What an action's clock tells: its clip's events, its laps and its end; and the clock-less pose of
// `evaluate`, and several actions of one clip.
import { animation } from './family.ts'
import { Mixer, type Action } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { lateAndLoadedOf } from './mixerSeek.fixture.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

/** A clip of one second moving the root's render order from 0 to 40, with events. */
const stepped = (events = [0, 0.5].map((time, i) => ({ time, name: `e${i}` }))) =>
  animation.clip('step', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 40])], { events })

/** An action of `clip` on a fresh root, and what it told, in order. */
function heard(clip = stepped()) {
  const root = new Object3D(),
    mixer = new Mixer(root),
    action = mixer.clipAction(clip),
    told: string[] = []
  action.onEvent = (name, from) => {
    assert.equal(from, action)
    told.push(name)
  }
  action.onLoop = () => told.push('loop')
  action.onFinished = () => told.push('end')
  return { root, mixer, action, told }
}

test('a clip holds its events and markers as given, and none when given none', () => {
  const events = [{ time: 0.2, name: 'a' }],
    markers = [{ time: 0.5, name: 'L' }]
  const clip = animation.clip('c', 1, [], { events, markers })
  assert.equal(clip.events, events)
  assert.equal(clip.markers, markers)
  assert.equal('events' in animation.clip('d', 1, []), false)
})

test('a listener alone takes the update that tells it: a lap, an end, the events', () => {
  const told: string[] = []
  const play = (listen: (action: Action) => void) => {
    const mixer = new Mixer(new Object3D()),
      action = mixer.clipAction(stepped())
    listen(action)
    action.play()
    mixer.update(0.75)
    mixer.update(0.5)
  }
  play((action) => (action.onLoop = () => told.push('loop')))
  play((action) => {
    action.loop = 'once'
    action.onFinished = () => told.push('end')
  })
  play((action) => (action.onEvent = (name) => told.push(name)))
  assert.deepEqual(told, ['loop', 'end', 'e0', 'e1', 'e0'])
})

test('an event is told once as the clock passes it, from its own instant on', () => {
  const { mixer, action, told } = heard()
  action.play()
  mixer.update(0.25)
  assert.deepEqual(told, ['e0'], 'the event at the start, on the first move')
  mixer.update(0.25)
  assert.deepEqual(told, ['e0'], 'an event where a move arrives waits for the next')
  mixer.update(0.25)
  assert.deepEqual(told, ['e0', 'e1'])
  mixer.update(0.5)
  assert.deepEqual(told, ['e0', 'e1', 'loop', 'e0'], 'the lap seam told once, as the lap opens')
})

test("an event at a repeat's very end is told once a lap, as its lap ends", () => {
  const { mixer, action, told } = heard(stepped([{ time: 1, name: 'end of lap' }]))
  action.play()
  mixer.update(0.75)
  mixer.update(1.5)
  assert.deepEqual(told, ['end of lap', 'loop', 'end of lap', 'loop'])
})

test('a move over several laps tells each lap and each event of every lap', () => {
  const { mixer, action, told } = heard()
  action.play()
  mixer.update(2.25)
  assert.deepEqual(told, ['e0', 'e1', 'loop', 'e0', 'e1', 'loop', 'e0'])
})

test('a clock played backwards tells its events backwards', () => {
  const { mixer, action, told } = heard()
  action.time = 1.75
  action.timeScale = -1
  action.play()
  mixer.update(1.5)
  // The seam's event belongs to the lap left, backwards: told before the lap.
  assert.deepEqual(told, ['e1', 'e0', 'loop', 'e1'])
})

test("a clock played backwards that lands on a seam ends the lap it left there, the seam's event told, step by step as in one move — the rich update there or on its way", () => {
  const backwards = () => {
    const h = heard()
    Object.assign(h.action, { time: 2, timeScale: -1 }).play()
    return h
  }
  const { late, loaded } = lateAndLoadedOf(
    backwards,
    ({ told }) => [...told],
    [
      ({ mixer }) => {
        for (let f = 0; f < 8; f++) mixer.update(0.25)
      },
      ({ mixer }) => void mixer.update(0),
    ],
    1,
  )
  assert.deepEqual(loaded[1], ['e1', 'e0', 'loop', 'e1', 'e0', 'loop'], 'each lap and its seam')
  const once = backwards()
  once.mixer.update(2)
  assert.deepEqual(once.told, loaded[1], 'one move over it tells the same')
  assert.deepEqual(late[1], loaded[1], 'the rich update on its way')
})

test('a ping-pong tells its turns as laps and its events both ways', () => {
  const { mixer, action, told } = heard()
  action.loop = 'pingpong'
  action.play()
  mixer.update(1.25)
  assert.deepEqual(told, ['e0', 'e1', 'loop'])
  mixer.update(0.5)
  assert.deepEqual(told, ['e0', 'e1', 'loop', 'e1'])
})

test('a once action tells an event at its very end, then its end, once', () => {
  const { root, mixer, action, told } = heard(stepped([{ time: 1, name: 'last' }]))
  action.loop = 'once'
  action.play()
  mixer.update(0.75)
  mixer.update(0.75)
  assert.deepEqual(told, ['last', 'end'])
  assert.equal(root.renderOrder, 40)
  mixer.update(1)
  assert.deepEqual(told, ['last', 'end'])
})

test("an update tells its events and laps first, then its ends — a fade out's, a 'once' action's —, as Unreal triggers its notifies, then its montages' ends: the rich update there or on its way", () => {
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const mixer = new Mixer(new Object3D()),
        told: string[] = [],
        ends = Object.assign(mixer.clipAction(stepped([])), { loop: 'once' as const, time: 0.9 }),
        cued = Object.assign(mixer.clipAction(stepped([{ time: 0.95, name: 'e' }])), { time: 0.9 }),
        fades = mixer.clipAction(stepped([]))
      ends.onFinished = () => told.push('A end')
      cued.onEvent = (name) => told.push(`B ${name}`)
      fades.onFinished = () => told.push('F end')
      for (const action of [ends, cued, fades]) action.play()
      fades.fadeOut(0.05)
      return { mixer, told }
    },
    ({ told }) => [...told],
    [({ mixer }) => void mixer.update(0.2), ({ mixer }) => void mixer.update(0)],
    1,
  )
  assert.deepEqual(loaded[1], ['B e', 'F end', 'A end'], 'the event, then the ends in turn')
  assert.deepEqual(late[0], [], 'nothing told while it is on its way')
  assert.deepEqual(late[1], loaded[1], 'once it arrived, as the update told them')
})

test('a once action standing still at its end keeps playing its last pose', () => {
  const root = new Object3D(),
    mixer = new Mixer(root),
    action = mixer.play(stepped())
  action.loop = 'once'
  action.timeScale = 0
  action.time = 1
  for (let i = 0; i < 3; i++) mixer.update(0.1)
  assert.equal(action.playingNow, true)
  assert.equal(root.renderOrder, 40)
})

test('evaluate poses every playing action at a time of the mixer, with no clock', () => {
  const root = new Object3D(),
    mixer = new Mixer(root),
    clip = stepped()
  const late = mixer.clipAction(clip, { instance: 'late' }).play()
  late.startTime = 0.5
  late.timeScale = 2
  const told: string[] = []
  late.onEvent = (name) => told.push(name)
  assert.equal(mixer.evaluate(0.75), mixer)
  // (0.75 − 0.5) · 2 = 0.5 s into the clip: 20.
  assert.equal(late.time, 0.5)
  assert.equal(root.renderOrder, 20)
  mixer.evaluate(0.625)
  assert.equal(root.renderOrder, 10)
  assert.deepEqual(told, [], 'no event without a clock')
  // A held action keeps the time it holds: the mean of 10 and its 30.
  const held = mixer.clipAction(clip, { instance: 'held' }).play()
  held.timeScale = 0
  held.time = 0.75
  mixer.evaluate(0.625)
  assert.equal(held.time, 0.75)
  assert.equal(root.renderOrder, 20)
})

test('two actions of one clip play apart, each asked by its instance', () => {
  const root = new Object3D(),
    mixer = new Mixer(root),
    clip = stepped()
  const plain = mixer.clipAction(clip),
    first = mixer.clipAction(clip, { instance: 1 }),
    second = mixer.clipAction(clip, { instance: 2 })
  assert.notEqual(first, plain)
  assert.notEqual(first, second)
  assert.equal(mixer.clipAction(clip, { instance: 1 }), first)
  assert.equal(mixer.clipAction(clip), plain)
  first.play()
  second.play()
  first.time = 0.25
  second.time = 0.75
  mixer.update(0)
  // Their mean: 10 and 30.
  assert.equal(root.renderOrder, 20)
  mixer.stopAll()
  assert.equal(first.playingNow || second.playingNow, false)
})
