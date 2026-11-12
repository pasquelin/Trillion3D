import test from 'node:test'
import assert from 'node:assert/strict'
// A clip's windows (`ClipEvent.duration`, Unreal's notify states) as its actions tell them: opened
// as a move of the clock overlaps them from either side (`onEvent`), closed once a move or a seek
// leaves the clock outside them or as the action stops, fades out, is scrubbed or is let go by a
// graph (`onEventEnd`), with nothing made, in Unreal's order; and an action that counts for nothing
// tells none, as Unreal fires a notify at `ZERO_ANIMWEIGHT_THRESH` and above alone.
// `mixerEventOverlap.test.ts` enters them mid-way.
import { PerformanceObserver } from 'node:perf_hooks'
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { createGraph } from './graph/animationGraph.ts'
import { endWindows, tellEvents } from './actionEvents.ts'
import { dispatch, hold } from './actionTell.ts'
import { ENDS, EVENTS, told } from './mixerLog.ts'
import { gcOf } from '../../runtime/collect.fixture.ts'
import { SWING, clip, heard as heardOf } from './mixerEvents.fixture.ts'
import type { ClipEvent } from './clip.ts'

installRich()

/** A window from 0.25 s to 0.75 s and an instant inside it. */
const TAPPED = [...SWING, { name: 'tap', time: 0.5 }]

/** An action of `events`' clip, the window and its instant by default, and what it told. */
const heard = (events: ClipEvent[] = TAPPED) => heardOf(events)

test('a window opens as the clock enters it and closes as it leaves it, forward and back', () => {
  const forward = heard()
  forward.action.play()
  for (let i = 0; i < 4; i++) forward.mixer.update(0.25)
  assert.deepEqual(forward.told, ['swing', 'tap', '/swing', 'loop'])
  // Backward the clock enters at the window's end and leaves at its start.
  const back = heard()
  back.action.time = 1
  back.action.timeScale = -1
  back.action.play()
  back.mixer.update(0.3)
  assert.deepEqual(back.told, ['swing'], 'opened at 0.75, entered from its end')
  back.mixer.update(0.3)
  assert.deepEqual(back.told, ['swing', 'tap'])
  back.mixer.update(0.3)
  assert.deepEqual(back.told, ['swing', 'tap', '/swing'], 'closed at 0.25')
})

test('a listener of the closes alone takes the update that tells them', () => {
  const mixer = new Mixer(new Object3D()),
    action = mixer.clipAction(clip(SWING)),
    closed: string[] = []
  action.onEventEnd = (name) => closed.push(name)
  action.play()
  for (let i = 0; i < 4; i++) mixer.update(0.25)
  assert.deepEqual(closed, ['swing'])
})

test('a stretch tells its instants, then the closings, then the openings, as Unreal does', () => {
  // Unreal's `TriggerAnimNotifies`: the notifies, then `NotifyEnd`, then `NotifyBegin`; the move
  // done, the windows it passed closed.
  const one = heard([
    { name: 'a', time: 0.1, duration: 0.1 },
    { name: 'b', time: 0.3 },
    { name: 'c', time: 0.4, duration: 0.2 },
  ])
  one.action.play()
  one.mixer.update(0.9)
  assert.deepEqual(one.told, ['b', 'a', 'c', '/a', '/c'])
  // Past the seam, the window left closes before the one entered opens.
  const seam = heard([
    { name: 'in', time: 0.1, duration: 0.2 },
    { name: 'out', time: 0.8, duration: 0.1 },
  ])
  seam.action.time = 0.82
  seam.action.play()
  seam.mixer.update(0.05)
  seam.mixer.update(0.4)
  assert.deepEqual(seam.told, ['out', 'loop', '/out', 'in'])
  // Backward, the instants from the latest down, then the windows where the clock enters them:
  // at their end, the latest first.
  const back = heard([
    { name: 'long', time: 0.1, duration: 0.7 },
    { name: 'short', time: 0.5, duration: 0.2 },
    { name: 'tap', time: 0.65 },
  ])
  back.action.time = 1
  back.action.timeScale = -1
  back.action.play()
  back.mixer.update(0.4)
  assert.deepEqual(back.told, ['tap', 'long', 'short'])
})

test("a window past the clip's end closes at the end: a repeat's seam, a once action's end", () => {
  const late = [{ name: 'late', time: 0.75, duration: 1 }]
  const repeat = heard(late)
  repeat.action.play()
  repeat.mixer.update(0.8)
  repeat.mixer.update(0.4)
  assert.deepEqual(repeat.told, ['late', 'loop', '/late'], 'closed once the move is done')
  const once = heard(late)
  once.action.loop = 'once'
  once.action.play()
  once.mixer.update(0.8)
  once.mixer.update(0.4)
  assert.deepEqual(once.told, ['late', '/late', 'end'])
  // One opening past the clip's end stands at that end, as the compiler moves it: entered as a move
  // reaches it, left at the seam; a clock going back from the end never enters it.
  const ahead = heard([{ name: 'past', time: 1.5, duration: 1 }])
  ahead.action.play()
  ahead.mixer.update(0.9)
  ahead.mixer.update(0.2)
  assert.deepEqual(ahead.told, ['past', 'loop', '/past'], 'forward, at the end')
  const past = heard([{ name: 'past', time: 1.5, duration: 1 }])
  past.action.timeScale = -1
  past.action.time = 2
  past.action.play()
  past.mixer.update(1.5)
  assert.deepEqual(past.told, ['loop'], 'backward')
})

test('a ping-pong turning inside a window opens it once and closes it as it leaves', () => {
  const { mixer, action, told } = heard([{ name: 'turn', time: 0.75, duration: 0.25 }])
  action.loop = 'pingpong'
  action.play()
  mixer.update(0.9)
  mixer.update(0.2)
  assert.deepEqual(told, ['turn', 'loop'])
  mixer.update(0.2)
  assert.deepEqual(told, ['turn', 'loop', '/turn'])
})

test('a stop, a fade out, a seek out of them and a scrub close the windows held open', () => {
  const close = (end: (mixer: Mixer, action: ReturnType<typeof heard>['action']) => void) => {
    const { mixer, action, told } = heard()
    action.play()
    mixer.update(0.4)
    end(mixer, action)
    return told
  }
  assert.deepEqual(
    close((_, action) => action.stop()),
    ['swing', '/swing'],
  )
  assert.deepEqual(
    close((mixer, action) => {
      action.fadeOut(0.05)
      mixer.update(0.05)
    }),
    ['swing', '/swing', 'end'],
  )
  assert.deepEqual(
    close((_, action) => action.seek(0.9)),
    ['swing', '/swing'],
  )
  // A seek landing inside keeps it open, told nothing, as Unreal's `SetPosition` sets the time
  // alone and the next frame's range still meets the window.
  assert.deepEqual(
    close((mixer, action) => {
      action.seek(0.6)
      mixer.update(0.05)
    }),
    ['swing'],
  )
  assert.deepEqual(
    close((mixer) => mixer.evaluate(0.6)),
    ['swing', '/swing'],
  )
})

test('an action counting for nothing tells none, and ends what it held open', () => {
  const silent = heard()
  silent.action.weight = 0
  silent.action.play()
  silent.mixer.update(0.9)
  assert.deepEqual(silent.told, [])
  const faint = heard()
  faint.action.weight = 2e-5
  faint.action.play()
  faint.mixer.update(0.4)
  assert.deepEqual(faint.told, ['swing'], 'above 1e-5, it tells')
  faint.action.weight = 1e-5
  faint.mixer.update(0.05)
  assert.deepEqual(faint.told, ['swing'], 'at 1e-5 itself, Unreal’s threshold, it tells')
  faint.action.weight = 0.9e-5
  faint.mixer.update(0.15)
  assert.deepEqual(faint.told, ['swing', '/swing'], 'below, the tap untold, the window ended')
})

test('a clip of instants never makes the windows’ list; a clip of windows makes one and keeps it', () => {
  const instants = heard([
    { name: 'a', time: 0.25 },
    { name: 'b', time: 0.5, duration: 0 },
  ])
  instants.action.play()
  for (let i = 0; i < 100; i++) instants.mixer.update(0.3)
  assert.equal(instants.told.filter((name) => name === 'b').length, 30)
  assert.equal(instants.action._open, undefined)
  const windows = heard()
  windows.action.play()
  windows.mixer.update(0.4)
  const open = windows.action._open
  assert.deepEqual([open, windows.action._opened], [[SWING[0]], 1])
  for (let i = 0; i < 100; i++) windows.mixer.update(0.3)
  assert.equal(windows.action._open, open, 'the same list, every lap')
  windows.action.stop()
  assert.equal(windows.action._opened, 0)
  // A clip of no events, listened to: nothing told, nothing made.
  const mixer = new Mixer(new Object3D()),
    still = mixer.clipAction(animation.clip('still', 1, clip([]).tracks)),
    told: string[] = []
  still.onEvent = still.onEventEnd = (name) => told.push(name)
  still.play()
  for (let i = 0; i < 10; i++) mixer.update(0.3)
  assert.deepEqual([told, still._open], [[], undefined])
})

test('opening and closing windows, lap after lap, makes nothing', async () => {
  const { action } = heard([
    { name: 'a', time: 0.125, duration: 0.125 },
    { name: 'b', time: 0.25, duration: 0.5 },
    { name: 'c', time: 0.5, duration: 0.375 },
  ])
  let listened = 0
  action.onEvent = action.onEventEnd = () => listened++
  // Each lap opens the three and closes `a` where the clock leaves it at 0.625 — the later two
  // moved down —, held and told as an update does (`writeRich`), then closes the two others as a
  // page's stop does, told at once.
  const laps = (count: number) => {
    for (let lap = 0; lap < count; lap++) {
      const from = told.count,
        was = hold(true)
      tellEvents(action, 0, 0.625, false, EVENTS | ENDS)
      endWindows(action, false, 0.625)
      hold(was)
      dispatch(from)
      endWindows(action)
    }
  }
  laps(10_000)
  // What the warm-up left is collected first: only a collection the laps start counts.
  gcOf()()
  let collections = 0,
    start = Infinity,
    end = -Infinity
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.startTime >= start && entry.startTime <= end) collections++
  })
  observer.observe({ entryTypes: ['gc'] })
  start = performance.now()
  laps(200_000)
  end = performance.now()
  await new Promise((resolve) => setTimeout(resolve, 50))
  observer.disconnect()
  assert.equal(collections, 0, 'no collection while the laps ran')
  assert.deepEqual([listened, action._opened, told.count], [6 * 210_000, 0, 0])
})

test("a graph tells its leader's windows to `onEventEnd`, ends them as the state is left, and tells a state's first move", () => {
  const root = new Object3D(),
    mixer = new Mixer(root)
  const graph = createGraph(mixer, {
    states: {
      idle: { clip: clip([{ name: 'start', time: 0 }]) },
      swing: { clip: clip(SWING) },
    },
  })
  const told: string[] = []
  graph.onEvent = (name, state) => told.push(`${state}:${name}`)
  graph.onEventEnd = (name, state) => told.push(`${state}:/${name}`)
  mixer.update(0.1)
  assert.deepEqual(told, ['idle:start'], 'the event at the start of the state entered')
  graph.setState('swing')
  mixer.update(0.3)
  mixer.update(0.1)
  graph.setState('idle')
  mixer.update(0.1)
  assert.deepEqual(told, ['idle:start', 'swing:swing', 'idle:start', 'swing:/swing'])
  // A listener of the closes alone is heard too.
  const ends: string[] = []
  const alone = createGraph(new Mixer(new Object3D()), { states: { swing: { clip: clip(SWING) } } })
  alone.onEventEnd = (name, state) => ends.push(`${state}:/${name}`)
  for (let i = 0; i < 4; i++) alone.mixer.update(0.25)
  assert.deepEqual(ends, ['swing:/swing'])
})
