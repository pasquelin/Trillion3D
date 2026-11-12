import test from 'node:test'
import assert from 'node:assert/strict'
// The states a graph enters are told once the update that entered them ended, after the events and
// closes it passed (`Graph.onEnter`, `dispatch`): a listener that disposes the graph, stops the
// mixer's actions or forces a state finds the update whole — nothing driven after the graph let go,
// each window heard open closed once, the next graph of the mixer driven that update. A graph a
// parameter's function disposes mid-update is driven no further, and the next one still is, however
// many the function lets go of.
import { Mixer } from '../mixer.ts'
import { Object3D } from '../../object/object3d.ts'
import { clip } from '../mixerEvents.fixture.ts'
import { createGraph } from './animationGraph.ts'
import type { AnimationGraph } from './graphTypes.ts'

/** What `graph` tells, written into `heard`: `name@state` an event, `/name@state` a close,
 *  `from>state` a state entered. */
function hear(graph: AnimationGraph, heard: string[]) {
  graph.onEvent = (event, state) => heard.push(`${event}@${state}`)
  graph.onEventEnd = (event, state) => heard.push(`/${event}@${state}`)
  graph.onEnter = (state, from) => heard.push(`${from}>${state}`)
}

/** A graph on `mixer` going from `idle` — a window from 0.1 s to 0.9 s — to `dead` — an instant at
 *  its start — once `dead` is set, what it tells written into `heard`. */
function dying(mixer: Mixer, heard: string[]) {
  const graph = createGraph(mixer, {
    parameters: { dead: false },
    states: {
      idle: { clip: clip([{ name: 'w', time: 0.1, duration: 0.8 }], 'idle') },
      dead: { clip: clip([{ name: 'bang', time: 0 }], 'dead') },
    },
    transitions: [{ from: 'idle', to: 'dead', when: [{ param: 'dead', op: '==', value: 1 }] }],
  })
  hear(graph, heard)
  return graph
}

/** A graph on `mixer` of one state whose clip tells `tick` at 0.35 s, written into `heard`. */
function ticking(mixer: Mixer, heard: string[]) {
  const graph = createGraph(mixer, {
    states: { beat: { clip: clip([{ name: 'tick', time: 0.35 }], 'beat') } },
  })
  graph.onEvent = (event) => heard.push(event)
  return graph
}

test('a graph its listener disposes as it enters a state hears nothing more, its window closed once, the next graph driven', () => {
  const mixer = new Mixer(new Object3D()),
    heard: string[] = []
  const graph = dying(mixer, heard),
    next = ticking(mixer, heard),
    entered = graph.onEnter!
  graph.onEnter = (state, from) => {
    entered(state, from)
    graph.dispose()
  }
  mixer.update(0.3)
  graph.set('dead', true)
  mixer.update(0.1)
  mixer.update(0.5)
  assert.deepEqual(heard, ['w@idle', 'bang@dead', 'tick', 'idle>dead', '/w@idle'])
  assert.deepEqual(mixer._drivers, [next], 'the next graph alone drives the mixer')
})

test("a listener that stops the mixer's actions as a state is entered closes each window once, the update whole", () => {
  const mixer = new Mixer(new Object3D()),
    heard: string[] = []
  const graph = dying(mixer, heard),
    entered = graph.onEnter!
  graph.onEnter = (state, from) => {
    entered(state, from)
    mixer.stopAll()
  }
  mixer.update(0.3)
  graph.set('dead', true)
  mixer.update(0.1)
  assert.deepEqual(heard, ['w@idle', 'bang@dead', 'idle>dead', '/w@idle'])
})

test('a state a listener forces as another is entered is entered after it, and plays from the next update', () => {
  const mixer = new Mixer(new Object3D()),
    heard: string[] = []
  const graph = createGraph(mixer, {
    parameters: { go: false },
    states: {
      idle: { clip: clip([], 'idle') },
      walk: { clip: clip([{ name: 'step', time: 0 }], 'walk') },
      run: { clip: clip([{ name: 'dash', time: 0 }], 'run') },
    },
    transitions: [{ from: 'idle', to: 'walk', when: [{ param: 'go', op: '==', value: 1 }] }],
  })
  hear(graph, heard)
  const entered = graph.onEnter!
  graph.onEnter = (state, from) => {
    entered(state, from)
    if (state === 'walk') graph.setState('run')
  }
  mixer.update(0.1)
  graph.set('go', true)
  mixer.update(0.1)
  assert.deepEqual([heard, graph.state], [['step@walk', 'idle>walk', 'walk>run'], 'run'])
  mixer.update(0.1)
  assert.deepEqual(heard.slice(3), ['dash@run'], 'its first move, the next update')
})

test("a graph a parameter's function disposes mid-update drives nothing more, and the next graph is driven", () => {
  const mixer = new Mixer(new Object3D()),
    heard: string[] = []
  let gone = false
  const graph = createGraph(mixer, {
    parameters: {
      gone: () => {
        if (gone) graph.dispose()
        return 0
      },
    },
    states: { idle: { clip: clip([{ name: 'w', time: 0.1, duration: 0.8 }], 'idle') } },
  })
  hear(graph, heard)
  const next = ticking(mixer, heard)
  mixer.update(0.3)
  gone = true
  mixer.update(0.1)
  mixer.update(0.5)
  assert.deepEqual(heard, ['w@idle', '/w@idle', 'tick'])
  assert.deepEqual(mixer._drivers, [next])
})

test("a parameter's function that lets go of its graph and of one before it leaves the next graph driven that update", () => {
  const mixer = new Mixer(new Object3D()),
    heard: string[] = []
  let gone = false
  const first = ticking(mixer, []),
    middle = createGraph(mixer, {
      parameters: {
        gone: () => {
          if (!gone) return 0
          first.dispose()
          middle.dispose()
          return 0
        },
      },
      states: { idle: { clip: clip([], 'idle') } },
    }),
    last = ticking(mixer, heard)
  mixer.update(0.3)
  gone = true
  mixer.update(0.1)
  assert.deepEqual([heard, mixer._drivers], [['tick'], [last]])
})
