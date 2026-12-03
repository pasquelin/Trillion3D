import test from 'node:test'
import assert from 'node:assert/strict'
// A mixer whose clocks stand still asks its world no frame — a held action, a montage held, a
// graph standing on a held pose —, and a write of an action's time, weight or speed, or of a
// graph's parameter, asks one, as a node's move does.
import { animation } from './family.ts'
import { Mixer, advanceMixers } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { createGraph } from './graph/animationGraph.ts'

installRich()

/** A root whose world hears each pose asked, and a clip moving its render order 0 to 40 in 1 s. */
function rig() {
  const root = new Object3D(),
    asked: Object3D[] = []
  root._link = {
    pose: (node: Object3D) => asked.push(node),
    content: () => {},
    structure: () => {},
  } as unknown as typeof root._link
  const ramp = animation.clip('ramp', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 40])])
  return { root, asked, mixer: new Mixer(root), ramp }
}

test('an action held still asks no frame; a write of its time, weight or speed asks one', () => {
  const { root, asked, mixer, ramp } = rig()
  const held = mixer.play(ramp)
  held.timeScale = 0
  held.time = 0.5
  assert.equal(mixer.update(0.1), false, 'its pose written, no frame asked')
  assert.equal(advanceMixers(root, 0.1), false)
  assert.equal(root.renderOrder, 20)
  asked.length = 0
  held.time = 0.75
  assert.deepEqual(asked, [root], 'a frame asked')
  held.time = 0.8
  assert.equal(asked.length, 1, 'asked once until the next update')
  assert.equal(mixer.update(0.1), false)
  assert.equal(root.renderOrder, 32)
  held.time = 0.8
  assert.equal(asked.length, 1, 'the same time asks nothing')
  held.weight = 0.5
  assert.equal(asked.length, 2)
  assert.equal(mixer.update(0.1), false, 'a blend of still clocks asks none either')
  held.timeScale = 1
  assert.equal(asked.length, 3)
  assert.equal(mixer.update(0.1), true, 'a clock that moves asks the next frame')
})

test('an action played again while it plays, its time, weight and speed written as they are, asks no frame', () => {
  const { root, asked, mixer, ramp } = rig()
  const held = mixer.play(ramp)
  held.timeScale = 0
  assert.equal(mixer.update(0.1), false)
  asked.length = 0
  const { time, weight } = held
  held.play()
  mixer.play(ramp)
  held.time = time
  held.weight = weight
  held.timeScale = 0
  assert.deepEqual(asked, [], 'nothing changed: no frame asked')
  held.stop()
  held.play()
  assert.deepEqual(asked, [root], 'played again after a stop: a frame asked')
})

test('on the rich update, a held layer asks no frame and a fade asks frames until it ends', () => {
  const { root, mixer, ramp } = rig()
  const held = mixer.play(ramp)
  held.layer = 1
  held.timeScale = 0
  assert.equal(advanceMixers(root, 0.1), false)
  held.fadeOut(0.2)
  assert.equal(advanceMixers(root, 0.1), true, 'a fade moves')
  assert.equal(advanceMixers(root, 0.1), false, 'its end stops the action')
  assert.equal(held.playingNow, false)
})

test('a graph standing on a held pose asks no frame; a parameter set asks one', () => {
  const { root, asked, mixer, ramp } = rig()
  const graph = createGraph(mixer, {
    states: { once: { clip: ramp, loop: false }, loop: { clip: ramp } },
    parameters: { go: false },
    transitions: [{ from: 'once', to: 'loop', when: [{ param: 'go', op: '==', value: true }] }],
  })
  assert.equal(advanceMixers(root, 0.5), true, 'its clock moves')
  assert.equal(advanceMixers(root, 0.6), true, 'onto its end')
  assert.equal(advanceMixers(root, 0.1), false, 'held on its last pose')
  assert.equal(root.renderOrder, 40)
  asked.length = 0
  graph.set('go', true)
  assert.deepEqual(asked, [root])
  assert.equal(advanceMixers(root, 0.1), true, 'a looping state moves')
  assert.equal(advanceMixers(root, 0.1), true)
})

test('a mixer stopped by stopAll is walked again by a graph made on it', () => {
  const { root, mixer, ramp } = rig()
  mixer.play(ramp)
  assert.equal(advanceMixers(root, 0.1), true)
  mixer.stopAll()
  assert.equal(advanceMixers(root, 0.1), false, 'out of the loop')
  createGraph(mixer, { states: { loop: { clip: ramp } } })
  assert.equal(advanceMixers(root, 0.25), true)
  assert.equal(root.renderOrder, 10)
})

test('a graph cross-fading between held poses asks frames until the fade ends', () => {
  const { root, mixer, ramp } = rig()
  const high = animation.clip('high', 1, [animation.numberTrack('.renderOrder', [0, 1], [40, 40])])
  const graph = createGraph(mixer, {
    states: { low: { clip: ramp, speed: 0 }, high: { clip: high, speed: 0 } },
    parameters: { up: false },
    transitions: [
      { from: 'low', to: 'high', blend: 0.2, when: [{ param: 'up', op: '==', value: true }] },
    ],
  })
  assert.equal(advanceMixers(root, 0.1), false, 'a held pose')
  graph.set('up', true)
  assert.equal(advanceMixers(root, 0.1), true, 'the fade moves')
  assert.ok(root.renderOrder > 0 && root.renderOrder < 40, `${root.renderOrder} half way`)
  assert.equal(advanceMixers(root, 0.1), false, 'its end asks no more')
  assert.equal(root.renderOrder, 40)
})

test('ways beyond three an update are taken by the next, which they ask', () => {
  const { root, mixer } = rig()
  const at = (x: number) =>
    animation.clip(`at ${x}`, 1, [animation.numberTrack('.renderOrder', [0, 1], [x, x])])
  const go = [{ param: 'go', op: '==' as const, value: true }]
  const graph = createGraph(mixer, {
    states: Object.fromEntries([1, 2, 3, 4, 5].map((x) => [`s${x}`, { clip: at(x), speed: 0 }])),
    parameters: { go: false },
    transitions: [1, 2, 3, 4].map((x) => ({ from: `s${x}`, to: `s${x + 1}`, blend: 0, when: go })),
  })
  assert.equal(advanceMixers(root, 0.1), false)
  graph.set('go', true)
  assert.equal(advanceMixers(root, 0.1), true, 'three ways taken, a fourth due')
  assert.equal(graph.state, 's4')
  assert.equal(advanceMixers(root, 0.1), false, 'the last taken: nothing moves after it')
  assert.equal(graph.state, 's5')
  assert.equal(root.renderOrder, 5)
})

test("a write that changes an action's layer, mask, blend or root motion, or the root bone, asks one", () => {
  const { root, asked, mixer, ramp } = rig()
  const held = mixer.play(ramp)
  held.timeScale = 0
  const bones = [''],
    weights = [0.5]
  const writes: [string, () => void][] = [
    ['layer', () => (held.layer = 1)],
    ['bones', () => (held.bones = bones)],
    ['trackWeights', () => (held.trackWeights = weights)],
    ['blendMode', () => (held.blendMode = 'additive')],
    ['rootMotion', () => (held.rootMotion = true)],
    ['rootBone', () => (mixer.rootBone = 'hip')],
  ]
  for (const [name, write] of writes) {
    assert.equal(advanceMixers(root, 0.1), false, 'a held pose')
    asked.length = 0
    write()
    assert.deepEqual(asked, [root], `${name}: a frame asked`)
    advanceMixers(root, 0.1)
    asked.length = 0
    write()
    assert.deepEqual(asked, [], `${name}: the same value asks none`)
  }
})

test("a graph's weight or a parameter written as it stands asks no frame", () => {
  const { root, asked, mixer, ramp } = rig()
  const graph = createGraph(mixer, {
    states: { held: { clip: ramp, speed: 0 } },
    parameters: { go: false, pace: 2 },
  })
  assert.equal(advanceMixers(root, 0.1), false, 'a held pose')
  asked.length = 0
  graph.weight = 1
  graph.set('go', false).set('pace', 2)
  assert.deepEqual(asked, [], 'nothing changed')
  graph.weight = 0.5
  assert.deepEqual(asked, [root], 'a weight changed')
  advanceMixers(root, 0.1)
  asked.length = 0
  graph.set('pace', 1)
  assert.deepEqual(asked, [root], 'a parameter changed')
  advanceMixers(root, 0.1)
  asked.length = 0
  graph.set('pace', true)
  assert.deepEqual(asked, [root], 'a number become a boolean, though both count 1')
  assert.equal(graph.get('pace'), true)
})

test('a frame walks its mixers in the order they began to play; one a listener stops mid-walk, its own or one still to walk, is out of the walk from the next frame', () => {
  const scene = new Object3D(),
    heard: string[] = []
  const lap = animation.clip('lap', 0.5, [animation.numberTrack('.renderOrder', [0, 0.5], [0, 1])])
  // A mixer under `scene` whose action tells each lap it starts: one a frame of 0.6 s.
  const looping = (name: string) => {
    const root = new Object3D()
    scene.add(root)
    const mixer = new Mixer(root),
      action = mixer.clipAction(lap)
    action.onLoop = () => heard.push(name)
    action.play()
    return { mixer, action }
  }
  const a = looping('a'),
    b = looping('b')
  looping('c')
  looping('e')
  advanceMixers(scene, 0.6)
  assert.deepEqual(heard.splice(0), ['a', 'b', 'c', 'e'], 'in the order they began to play')
  // `a`'s listener, told at the end of `a`'s update, stops its own mixer and `b`'s, still to walk.
  a.action.onLoop = () => {
    heard.push('a')
    a.mixer.stopAll()
    b.mixer.stopAll()
  }
  advanceMixers(scene, 0.6)
  assert.deepEqual(heard.splice(0), ['a', 'c', 'e'], '`b` walked stopped, telling nothing')
  advanceMixers(scene, 0.6)
  assert.deepEqual(heard.splice(0), ['c', 'e'], 'both out of the walk, the others in their order')
  // Played again, `b` comes after the ones still playing, and a mixer new to play after it.
  b.action.play()
  looping('d')
  advanceMixers(scene, 0.6)
  assert.deepEqual(heard.splice(0), ['c', 'e', 'b', 'd'], 'the order kept as they came in')
})
