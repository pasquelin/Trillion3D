import test from 'node:test'
import assert from 'node:assert/strict'
// The states of an animation graph at play: blend spaces, their pace and sync, events, speeds,
// parameters read off functions and bodies, sync groups, layers and root motion.
import { animation } from '../family.ts'
import { Mixer } from '../mixer.ts'
import { Object3D } from '../../object/object3d.ts'
import { createGraph } from './animationGraph.ts'
import type { ClipMoment } from '../clip.ts'

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A root with nodes `a` and `b`, its mixer. */
function rig() {
  const root = new Object3D(),
    a = new Object3D(),
    b = new Object3D()
  a.name = 'a'
  b.name = 'b'
  root.add(a, b)
  return { root, a, b, mixer: new Mixer(root) }
}

/** A clip of `duration` moving `node`'s x from 0 to 1 over its length: x reads its fraction. */
const lap = (
  node: string,
  duration: number,
  moments: { events?: ClipMoment[]; markers?: ClipMoment[] } = {},
) =>
  animation.clip(
    node,
    duration,
    [animation.numberTrack(`${node}.position.x`, [0, duration], [0, 1])],
    moments,
  )

test('a blend space weighs its clips at the reading, at their blended pace, in step', () => {
  const { a, b, mixer } = rig()
  const graph = createGraph(mixer, {
    states: {
      move: {
        blend: {
          x: 'speed',
          samples: [
            { clip: lap('a', 1), x: 1 },
            { clip: lap('b', 0.5), x: 3 },
          ],
        },
      },
    },
    parameters: { speed: 2 },
  })
  mixer.update(0.2)
  // Half each: a lap takes 1 / (0.5 / 1 + 0.5 / 0.5) s; each clip at the same fraction, each
  // property halved over its rest of 0.
  close(a.position.x, 0.5 * 0.3, 'walk')
  close(b.position.x, 0.5 * 0.3, 'run')
  graph.set('speed', 1)
  mixer.update(0.1)
  close(a.position.x, 0.4, 'the walk alone, a lap a second')
  close(b.position.x, 0.5 * 0.3, 'the run let go keeps its last pose')
})

test("a blend space's followers line up on the markers they share with the leader", () => {
  const { a, b, mixer } = rig()
  const feet = (right: number) => ({
    markers: [
      { time: 0, name: 'L' },
      { time: right, name: 'R' },
    ],
  })
  createGraph(mixer, {
    states: {
      move: {
        blend: {
          x: 'speed',
          samples: [
            { clip: lap('a', 1, feet(0.5)), x: 0 },
            { clip: lap('b', 1, feet(0.2)), x: 1 },
          ],
        },
      },
    },
    parameters: { speed: 0.25 },
  })
  mixer.update(0.3)
  // The walk leads at 0.3, 60 % from L to R; the run takes 60 % of its own L to R: 0.12.
  close(a.position.x, 0.75 * 0.3)
  close(b.position.x, 0.25 * 0.12)
})

test('only the clip leading a state tells its events to the graph, with the state', () => {
  const { mixer } = rig()
  const told: string[] = []
  const graph = createGraph(mixer, {
    states: {
      move: {
        blend: {
          x: 'speed',
          samples: [
            { clip: lap('a', 1, { events: [{ time: 0.1, name: 'walk' }] }), x: 0 },
            { clip: lap('b', 1, { events: [{ time: 0.1, name: 'run' }] }), x: 1 },
          ],
        },
      },
    },
    parameters: { speed: 0.4 },
  })
  graph.onEvent = (name, state) => told.push(`${state}:${name}`)
  mixer.update(0.02)
  mixer.update(0.2)
  assert.deepEqual(told, ['move:walk'], 'the follower passed its event too, untold')
})

test("a state's speed is taken by a parameter, read by a function each update", () => {
  const { a, mixer } = rig()
  let rate = 0.5
  createGraph(mixer, {
    states: { walk: { clip: lap('a', 1), speed: 2, speedFrom: 'rate' } },
    parameters: { rate: () => rate },
  })
  mixer.update(0.25)
  close(a.position.x, 0.25)
  rate = 1
  mixer.update(0.25)
  close(a.position.x, 0.75)
})

test('a state that does not loop holds its last pose', () => {
  const { a, mixer } = rig()
  createGraph(mixer, { states: { once: { clip: lap('a', 1), loop: false } } })
  mixer.update(0.75)
  mixer.update(0.75)
  mixer.update(0.75)
  close(a.position.x, 1)
})

test('a body gives its speed, its heading along the root and its footing', () => {
  const { mixer } = rig()
  const body = { velocity: { x: 3, y: -1, z: 4 }, onGround: false }
  const graph = createGraph(mixer, { states: { idle: { clip: lap('a', 1) } }, body })
  mixer.update(0.1)
  close(graph.get('speed') as number, 5)
  close(graph.get('forward') as number, 4)
  close(graph.get('strafe') as number, -3)
  close(graph.get('verticalSpeed') as number, -1)
  assert.equal(graph.get('grounded'), false)
  mixer.root.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2)
  mixer.root.updateMatrixWorld()
  body.onGround = true
  mixer.update(0.1)
  // Turned a quarter about y, the root faces +x: its right is +z.
  close(graph.get('forward') as number, 3)
  close(graph.get('strafe') as number, 4)
  assert.equal(graph.get('grounded'), true)
})

test('a state entered beside one of its sync group starts where that one stands', () => {
  const { a, b, mixer } = rig()
  const graph = createGraph(mixer, {
    states: {
      walk: { clip: lap('a', 1), syncGroup: 'feet' },
      jog: { clip: lap('b', 2), syncGroup: 'feet' },
    },
    parameters: { fast: false },
    transitions: [{ from: 'walk', to: 'jog', when: [{ param: 'fast', op: '==', value: true }] }],
  })
  mixer.update(0.4)
  graph.set('fast', true)
  mixer.update(0.1)
  close(graph.stateWeight('jog'), 0.5, 'half way through its smooth 0.2 s')
  close(a.position.x, 0.5 * 0.5, 'the walk at 0.5')
  // Entered at the walk's 40 %: 0.8 s into its 2 s, then moved on with it to 0.9.
  close(b.position.x, 0.5 * 0.45, 'the jog in step')
})

test('a state entered beside one of its sync group lines up on the markers both clips hold', () => {
  const { b, mixer } = rig()
  const marked = (...feet: [number, string][]) => ({
    markers: feet.map(([time, name]) => ({ time, name })),
  })
  const graph = createGraph(mixer, {
    states: {
      walk: { clip: lap('a', 1, marked([0, 'L'], [0.2, 'M'], [0.5, 'R'])), syncGroup: 'feet' },
      jog: { clip: lap('b', 1.25, marked([0, 'L'], [0.25, 'X'], [1, 'R'])), syncGroup: 'feet' },
    },
    parameters: { fast: false },
    transitions: [{ from: 'walk', to: 'jog', when: [{ param: 'fast', op: '==', value: true }] }],
  })
  mixer.update(0.25)
  graph.set('fast', true)
  mixer.update(0.1)
  // The walk half way from L to R; the jog half way between its own L and R: 0.5 s, then 0.1 s on,
  // half blended in. The walk's M and the jog's X, markers the other holds none of, count for none.
  close(b.position.x, (0.5 * 0.6) / 1.25, 'the jog in step on L and R')
})

test('a graph faded out to nothing and back enters its state again, from its start', () => {
  const { a, mixer } = rig()
  const graph = createGraph(mixer, { states: { walk: { clip: lap('a', 1) } } })
  mixer.update(0.5)
  graph.weight = 0
  mixer.update(0.1)
  graph.weight = 1
  mixer.update(0.1)
  close(a.position.x, 0.1)
})

test("a graph's clips play in its layer, on its bones, and take its states' root motion", () => {
  const { a, b, mixer } = rig()
  mixer.play(lap('b', 1))
  mixer.play(
    animation.clip('a base', 1, [animation.vectorTrack('a.position', [0, 1], [0, 0, 0, 1, 0, 0])]),
  )
  const slide = animation.clip('slide', 1, [
    animation.vectorTrack('a.position', [0, 1], [0, 0, 0, 1, 0, 0]),
    animation.numberTrack('b.position.x', [0, 1], [9, 9]),
  ])
  createGraph(mixer, {
    states: { slide: { clip: slide, rootMotion: true } },
    layer: 1,
    bones: ['a'],
  })
  mixer.rootBone = 'a'
  mixer.update(0.5)
  // The root bone locked at its first key over the base's 0.5, its move given to the mixer.
  close(a.position.x, 0)
  close(mixer.rootMotion.position.x, 0.5)
  close(b.position.x, 0.5, 'the base under the layer, beside its bones')
})
