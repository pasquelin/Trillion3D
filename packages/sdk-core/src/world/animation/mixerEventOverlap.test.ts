import test from 'node:test'
import assert from 'node:assert/strict'
// A clip's window (`ClipEvent.duration`) entered mid-way opens as Unreal opens a notify state its
// frame's range overlaps (`GetAnimNotifiesFromDeltaPositions`, then `TriggerAnimNotifies`' diff of
// the states active): after a seek, a play or a fade in from inside it, a weight back above the
// threshold, a blend's new leader, a listener back; a window a repeat's seam passes through, or a
// seek lands in, stays open; a listener stopping or seeking its action, told once the update
// ended, finds its move whole, then closes what it held open.
import { Mixer, type Action } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { createGraph } from './graph/animationGraph.ts'
import { SWING, clip, heard as heardOf } from './mixerEvents.fixture.ts'
import type { ClipEvent } from './clip.ts'

installRich()

/** An action of `events`' clip on a fresh root after `start`, then moved by `steps`, and what it
 *  told (`mixerEvents.fixture.ts`). */
function heard(start: (action: Action) => void, steps: number[], events: ClipEvent[] = SWING) {
  const { mixer, action, told } = heardOf(events)
  start(action)
  for (const step of steps) mixer.update(step)
  return told
}

test('a listener stopping its action finds its move told whole, then ends its windows', () => {
  // Unreal dispatches a tick's notifies once the tick advanced: a stop from one of them leaves the
  // others told, then ends the montage's notify states.
  const instant = heardOf([
    { name: 'stop', time: 0.1 },
    { name: 'w', time: 0.2, duration: 0.5 },
  ])
  instant.action.onEvent = (name) => {
    instant.told.push(name)
    if (name === 'stop') instant.action.stop()
  }
  instant.action.play()
  instant.mixer.update(0.5)
  assert.deepEqual(
    [instant.told, instant.action._opened],
    [['stop', 'w', '/w'], 0],
    'from an instant',
  )
  const lap = heardOf([
    { name: 'tap', time: 0.05 },
    { name: 'w', time: 0.1, duration: 0.2 },
  ])
  lap.action.onLoop = () => {
    lap.told.push('loop')
    lap.action.stop()
  }
  lap.action.play()
  lap.mixer.update(0.9)
  lap.mixer.update(0.2)
  assert.deepEqual(
    [lap.told, lap.action._opened],
    [['tap', 'w', '/w', 'loop', 'tap', 'w', '/w'], 0],
    'from a lap',
  )
  // Windows whose opening stops their action: each told opened, then closed once.
  const window = heardOf([
    { name: 'a', time: 0.1, duration: 0.4 },
    { name: 'b', time: 0.2, duration: 0.3 },
  ])
  window.action.onEvent = (name) => {
    window.told.push(name)
    window.action.stop()
  }
  window.action.play()
  window.mixer.update(0.5)
  assert.deepEqual([window.told, window.action._opened], [['a', 'b', '/a', '/b'], 0], 'its opening')
  // One its listener pauses (Unreal's `Pause`, `bPlaying` false) ends them by its mixer's next
  // update.
  const paused = heardOf(SWING)
  paused.action.onEvent = (name) => {
    paused.told.push(name)
    paused.action.playingNow = false
  }
  paused.action.play()
  paused.mixer.update(0.5)
  paused.mixer.update(0.1)
  assert.deepEqual([paused.told, paused.action._opened], [['swing', '/swing'], 0], 'paused')
})

test("a listener's seek is honoured: what the move opens closes where the seek took the clock", () => {
  // Out of the window it is told of: closed by the seek and never opened again, told once.
  const out = heardOf(SWING)
  out.action.onEvent = (name) => {
    if (out.told.push(name) > 8) throw new Error('told again and again')
    out.action.seek(0.9)
  }
  out.action.play()
  out.mixer.update(0.5)
  assert.deepEqual([out.told, out.action._opened], [['swing', '/swing'], 0], 'out of it')
  // Away from a window the same move opened: closed by the seek, which left the clock outside it.
  const jump = heardOf([
    { name: 'jump', time: 0.1 },
    { name: 'w', time: 0.15, duration: 0.15 },
  ])
  jump.action.onEvent = (name) => {
    jump.told.push(name)
    if (name === 'jump') jump.action.seek(0.9)
  }
  jump.action.play()
  jump.mixer.update(0.2)
  assert.deepEqual([jump.told, jump.action._opened], [['jump', 'w', '/w'], 0], 'away')
})

test('a window the clock comes inside of opens on the next move, and closes as it leaves', () => {
  const sought = heard(
    (action) => {
      action.play()
      action.seek(0.5)
    },
    [0.2, 0.2],
  )
  assert.deepEqual(sought, ['swing', '/swing'], 'a seek into it')
  const set = heard(
    (action) => {
      action.time = 0.5
      action.play()
    },
    [0.2, 0.2],
  )
  assert.deepEqual(set, ['swing', '/swing'], 'a play from its middle')
  const faded = heard(
    (action) => {
      action.time = 0.5
      action.fadeIn(0.4)
    },
    [0.2, 0.2],
  )
  assert.deepEqual(faded, ['swing', '/swing'], 'a fade in from its middle')
})

test('a seek landing in a window held open keeps it, told nothing, whichever way the action plays', () => {
  // Onto its start from past it playing forward, onto its end from before it playing backward:
  // Unreal's `SetPosition` sets the time alone, and the next frame's range still meets the window.
  for (const [scale, at] of [
    [1, 0.25],
    [-1, 0.75],
  ] as const) {
    const mixer = new Mixer(new Object3D()),
      action = mixer.clipAction(clip(SWING)),
      told: string[] = []
    action.onEvent = (name) => told.push(name)
    action.onEventEnd = (name) => told.push(`/${name}`)
    action.timeScale = scale
    action.time = 0.5
    action.play()
    mixer.update(0.125)
    action.seek(at)
    mixer.update(0.125)
    assert.deepEqual(told, ['swing'], `played at ${scale}, sought to ${at}`)
  }
})

test('a window held open as its listeners leave closes, told to nobody: heard again, it opens', () => {
  // An `onFinished` keeps the rich update, whose move walks the clip for the open window alone;
  // with none, the open window keeps that update.
  for (const keepsRich of [true, false]) {
    const mixer = new Mixer(new Object3D()),
      action = mixer.clipAction(clip(SWING)),
      told: string[] = []
    const listen = () => {
      action.onEvent = (name) => told.push(name)
      action.onEventEnd = (name) => told.push(`/${name}`)
    }
    listen()
    if (keepsRich) action.onFinished = () => undefined
    action.play()
    mixer.update(0.375)
    action.onEvent = action.onEventEnd = null
    mixer.update(0.125)
    assert.equal(action._opened, 0, 'closed by the move')
    listen()
    mixer.update(0.125)
    mixer.update(0.25)
    assert.deepEqual(told, ['swing', 'swing', '/swing'], `rich kept: ${keepsRich}`)
  }
})

test('a weight back above the threshold inside a window opens it again, whatever the loop', () => {
  for (const loop of ['repeat', 'once'] as const) {
    const mixer = new Mixer(new Object3D()),
      action = mixer.clipAction(clip(SWING)),
      told: string[] = []
    action.loop = loop
    action.onEvent = (name) => told.push(name)
    action.onEventEnd = (name) => told.push(`/${name}`)
    action.play()
    mixer.update(0.3)
    action.weight = 0
    mixer.update(0.1)
    assert.deepEqual(told, ['swing', '/swing'], `${loop}: a weight of nothing ends it`)
    action.weight = 1
    mixer.update(0.1)
    assert.deepEqual(told, ['swing', '/swing', 'swing'], `${loop}: back, it opens again`)
  }
})

test('backward, a window opens as the clock arrives at its end and closes as it reaches its start', () => {
  for (const loop of ['repeat', 'once'] as const) {
    const told = heard(
      (action) => {
        action.loop = loop
        action.time = 1
        action.timeScale = -1
        action.play()
      },
      [0.25],
    )
    assert.deepEqual(told, ['swing'], `${loop}: arrived at its end`)
  }
  const steps = (count: number) =>
    heard(
      (action) => {
        action.time = 1
        action.timeScale = -1
        action.play()
      },
      Array.from({ length: count }, () => 0.25),
    )
  assert.deepEqual(steps(2), ['swing'], 'held inside')
  assert.deepEqual(steps(3), ['swing', '/swing'], 'closed at its start')
  assert.deepEqual(steps(4), ['swing', '/swing', 'loop'], 'not entered from its start: a lap ends')
})

test('a ping-pong turning at the end of a window holds it open as it comes back', () => {
  const told = heard(
    (action) => {
      action.loop = 'pingpong'
      action.play()
    },
    [0.5, 0.5, 0.1],
    [{ name: 'turn', time: 0.75, duration: 0.25 }],
  )
  assert.deepEqual(told, ['turn', 'loop'])
})

test("a window a repeat's seam passes through stays open; one ended there closes once", () => {
  const whole = heard(
    (action) => action.play(),
    [0.4, 0.4, 0.4, 0.4],
    [{ name: 'w', time: 0, duration: 1 }],
  )
  assert.deepEqual(whole, ['w', 'loop'], 'held open across the seam')
  const wrapped = heard((action) => action.play(), [0.6, 0.7], SWING)
  assert.deepEqual(wrapped, ['swing', 'loop'], 'left and entered again within one move: open')
})

test("a blend's new leader opens its window mid-way, the old one's closed", () => {
  const mixer = new Mixer(new Object3D())
  const samples = [
    { clip: clip([{ name: 'slow', time: 0.25, duration: 0.5 }], 'walk'), x: 0 },
    { clip: clip([{ name: 'fast', time: 0.25, duration: 0.5 }], 'run'), x: 1 },
  ]
  const graph = createGraph(mixer, {
    parameters: { speed: 0 },
    states: { move: { blend: { x: 'speed', samples } } },
  })
  const told: string[] = []
  graph.onEvent = (name) => told.push(name)
  graph.onEventEnd = (name) => told.push(`/${name}`)
  mixer.update(0.4)
  assert.deepEqual(told, ['slow'])
  graph.set('speed', 1)
  mixer.update(0.1)
  assert.deepEqual(told, ['slow', '/slow', 'fast'], 'the leader changed inside the window')
  mixer.update(0.4)
  assert.deepEqual(told, ['slow', '/slow', 'fast', '/fast'])
})
