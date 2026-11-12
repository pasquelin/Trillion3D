import test from 'node:test'
import assert from 'node:assert/strict'
// The machine of an animation graph: its ways, their rules and priorities, its cross-fades.
import { animation } from '../family.ts'
import { Mixer, advanceMixers, richUpdate } from '../mixer.ts'
import { Object3D } from '../../object/object3d.ts'
import { createGraph } from './animationGraph.ts'
import type { GraphDefinition } from './graphTypes.ts'

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A clip of `duration` holding the root's render order at `value`. */
const hold = (name: string, value: number, duration = 1) =>
  animation.clip(name, duration, [
    animation.numberTrack('.renderOrder', [0, duration], [value, value]),
  ])

const idle = hold('idle', 0),
  walk = hold('walk', 10),
  run = hold('run', 20)

/** A graph of `definition` on a fresh root, and the root. */
function graphOf(definition: GraphDefinition) {
  const root = new Object3D(),
    mixer = new Mixer(root)
  return { root, mixer, graph: createGraph(mixer, definition) }
}

const faster = (value: number) => [{ param: 'speed', op: '>' as const, value }]

test('a way whose condition holds cross-fades into its state over its blend', () => {
  const entered: string[] = []
  const { root, mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk } },
    parameters: { speed: 0 },
    transitions: [{ from: 'idle', to: 'walk', when: faster(0.1), blend: 0.4, curve: 'linear' }],
  })
  graph.onEnter = (state, from) => entered.push(`${from}>${state}`)
  mixer.update(0.1)
  assert.equal(graph.state, 'idle')
  assert.equal(root.renderOrder, 0)
  graph.set('speed', 1)
  assert.equal(graph.get('speed'), 1)
  for (const expected of [2.5, 5, 7.5, 10]) {
    mixer.update(0.1)
    close(root.renderOrder, expected)
    close(graph.stateWeight('idle') + graph.stateWeight('walk'), 1)
  }
  assert.equal(graph.state, 'walk')
  assert.deepEqual(entered, ['idle>walk'])
})

test("a cross-fade eases by Unreal's Hermite cubic unless asked linear, over 0.2 s", () => {
  const { root, mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk } },
    parameters: { speed: 1 },
    transitions: [{ from: 'idle', to: 'walk', when: faster(0.1) }],
  })
  mixer.update(0.05)
  // A quarter of 0.2 s, eased: 3t² − 2t³.
  close(root.renderOrder, 10 * (3 * 0.0625 - 2 * 0.015625))
  mixer.update(0.15)
  close(graph.stateWeight('walk'), 1)
})

test('the ways out of a state are weighed by priority, then as listed, from any state too', () => {
  const { mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk }, run: { clip: run } },
    parameters: { speed: 5 },
    transitions: [
      { from: 'idle', to: 'walk', when: faster(0.1), priority: 2 },
      { to: 'run', when: faster(4), priority: 1 },
      { from: 'run', to: 'walk', when: [{ param: 'speed', op: '<', value: 4 }] },
    ],
  })
  const entered: string[] = []
  graph.onEnter = (state) => entered.push(state)
  mixer.update(0.1)
  assert.equal(graph.state, 'run')
  assert.deepEqual(entered, ['run'], 'a way from any state is not taken into the state it is in')
  graph.set('speed', 2)
  mixer.update(0.1)
  assert.equal(graph.state, 'walk')
})

test('a way waits for its exit time, a fraction of the clip it leaves', () => {
  const { mixer, graph } = graphOf({
    states: { land: { clip: hold('land', 5) }, idle: { clip: idle } },
    transitions: [{ from: 'land', to: 'idle', exitTime: 0.5, blend: 0 }],
  })
  mixer.update(0.25)
  mixer.update(0.2)
  mixer.update(0.05)
  // Read before the clips move: 0.45 of the clip played.
  assert.equal(graph.state, 'land')
  mixer.update(0.05)
  assert.equal(graph.state, 'idle')
})

test("an automatic rule takes its way the blend's seconds before the clip ends, the blend ending with it", () => {
  const ramp = animation.clip('jump', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 100])])
  const { root, mixer, graph } = graphOf({
    states: { jump: { clip: ramp, loop: false }, fall: { clip: hold('fall', 0) } },
    transitions: [{ from: 'jump', to: 'fall', atEnd: true, blend: 0.3, curve: 'linear' }],
  })
  mixer.update(0.5)
  mixer.update(0.3)
  assert.equal(graph.state, 'jump', '0.5 s left when the rule was read')
  close(root.renderOrder, 80)
  mixer.update(0.2)
  // 0.8 s played when the rule was read: 0.2 s left, the blend shortened to them.
  assert.equal(graph.state, 'fall')
  close(graph.stateWeight('fall'), 1)
  close(root.renderOrder, 0)
})

test('a fade interrupted keeps blending under the next one, the weights summing to one', () => {
  const { mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk }, run: { clip: run } },
    parameters: { speed: 0 },
    transitions: [
      { from: 'idle', to: 'walk', when: faster(0.1), blend: 1, curve: 'linear' },
      { from: 'walk', to: 'run', when: faster(4), blend: 1, curve: 'linear' },
    ],
  })
  graph.set('speed', 1)
  mixer.update(0.5)
  graph.set('speed', 5)
  mixer.update(0.25)
  // Unreal's state weights: the first fade at 0.75 under the second at 0.25.
  close(graph.stateWeight('idle'), 0.25 * 0.75)
  close(graph.stateWeight('walk'), 0.75 * 0.75)
  close(graph.stateWeight('run'), 0.25)
  mixer.update(0.25)
  close(graph.stateWeight('idle'), 0, 'the first fade done')
  close(graph.stateWeight('walk'), 0.5)
  close(graph.stateWeight('run'), 0.5)
})

test('a fade into a state that still counts is shortened by the weight it holds', () => {
  const { mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk } },
    parameters: { speed: 1 },
    transitions: [
      { from: 'idle', to: 'walk', when: faster(0.1), blend: 1, curve: 'linear' },
      {
        from: 'walk',
        to: 'idle',
        when: [{ param: 'speed', op: '<', value: 0.1 }],
        blend: 1,
        curve: 'linear',
      },
    ],
  })
  mixer.update(0.25)
  graph.set('speed', 0)
  mixer.update(0.125)
  // Idle held 0.75 when the way back was taken: its fade lasts 0.25 s, half of it gone, under
  // the first fade at 0.375.
  close(graph.stateWeight('idle'), (1 - 0.375) * 0.5 + 0.5)
  mixer.update(0.125)
  close(graph.stateWeight('idle'), 1, 'its fade done with the quarter second')
})

test('a forced state is entered whatever the ways say, and the machine leads on from it', () => {
  const { root, mixer, graph } = graphOf({
    states: { idle: { clip: idle }, walk: { clip: walk }, run: { clip: run } },
    transitions: [{ from: 'run', to: 'walk', blend: 0 }],
  })
  graph.setState('run')
  mixer.update(0.1)
  assert.equal(graph.state, 'walk')
  assert.equal(root.renderOrder, 10)
  assert.throws(() => graph.setState('swim'), /no state 'swim'/)
})

test('a graph holds its mixer in the loop, and lets go of it disposed', () => {
  const { root, mixer, graph } = graphOf({ states: { idle: { clip: idle } } })
  assert.equal(advanceMixers(root, 0.1), true)
  graph.dispose()
  assert.equal(mixer._drivers.length, 0)
  assert.equal(advanceMixers(root, 0.1), false)
})

test('a graph made again and again on one mixer, each disposed, leaves it the actions of one', () => {
  const mixer = new Mixer(new Object3D()),
    walked = new Set<number>()
  for (let i = 0; i < 100; i++) {
    const graph = createGraph(mixer, { states: { idle: { clip: idle }, walk: { clip: walk } } })
    const write = richUpdate.write!
    richUpdate.write = (on, actions, ...rest) => (
      walked.add(actions.length),
      write(on, actions, ...rest)
    )
    mixer.update(0.1)
    richUpdate.write = write
    graph.dispose()
  }
  assert.deepEqual([...walked], [2], 'its update walks the two clips of one graph, never more')
})

test('a graph refuses by name what it cannot read', () => {
  const mixer = new Mixer(new Object3D())
  assert.throws(() => createGraph(mixer, { states: {} }), /at least one state/)
  assert.throws(() => createGraph(mixer, { states: { a: {} } }), /'a' plays no clip/)
  assert.throws(
    () => createGraph(mixer, { states: { a: { clip: idle } }, transitions: [{ to: 'b' }] }),
    /'b', which no state is/,
  )
  assert.throws(
    () =>
      createGraph(mixer, {
        states: { a: { clip: idle } },
        transitions: [{ to: 'a', when: [{ param: 'speed', op: '>', value: 1 }] }],
      }),
    /'speed', which no parameter is/,
  )
  assert.throws(
    () =>
      createGraph(mixer, {
        states: { a: { clip: idle } },
        transitions: [{ to: 'a', when: [{ param: 'x', op: '=~' as '>', value: 1 }] }],
        parameters: { x: 0 },
      }),
    /'=~'/,
  )
  assert.throws(
    () =>
      createGraph(mixer, {
        states: { a: { clip: idle } },
        parameters: { speed: 1 },
        body: { velocity: [0, 0, 0] },
      }),
    /'speed' is the body's/,
  )
})
