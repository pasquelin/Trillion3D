import test from 'node:test'
import assert from 'node:assert/strict'
import { GCProfiler } from 'node:v8'
// A world's frame advances its mixers (`advanceMixers`) whether a clip plays or not: with none
// playing and no bank registered, the heap grows by less than 2 bytes a frame, the least of rounds
// once warm that ran no collection (`allocated`). A walk of an empty registry made an
// iterator, and the walk's record of the views (`holdWalk`) a new table at each clear: some 450
// bytes of garbage a frame, in every world. With clips and a bank playing, a frame makes nothing
// either: the mixers it walks copied into a list written over, and the views' record written
// over, where both were emptied each frame and made again. A mixer playing layers over its base,
// on the update of layers and masks (`mixerRich.ts`), or driven by a graph, makes nothing an
// update: its playing actions sorted by layer into lists written over; its actions' numbers read
// as plain fields, and its clocks' moves, clip times and weights handed in place (`handOver.ts`),
// where each, handed by value to a call the optimiser did not inline — an accessor among them —,
// was boxed: a number an action, each update.
import { gcOf } from '../../runtime/collect.fixture.ts'
import { Object3D } from '../object/object3d.ts'
import { animation, type ClipMoments } from './family.ts'
import { Mixer, advanceMixers } from './mixer.ts'
import { holdWalk } from './mixerHold.ts'
import { installRich } from './mixerRich.ts'
import { createBankClock } from './bankClock.ts'
import { createGraph } from './graph/animationGraph.ts'
import type { DecodedBanks } from '../../scene/core/animationBanks.ts'

/** The calls a proof runs before it measures, the calls of a round it measures, and the most
 *  rounds it runs. */
const WARM = 20_000,
  MEASURED = 10_000,
  MOST_ROUNDS = 12

/**
 * What `frame` makes a call once warm, against `bound`: the least bytes a call the heap grew by
 * over rounds of `MEASURED` calls, each after a collection, `WARM` calls first — rounds run until
 * one reads under `bound`, `MOST_ROUNDS` at most —, and the rounds it ran. A round in which V8 is
 * still making code — a path run twice in 180 calls settles late, the later on a loaded machine,
 * its optimiser on threads of its own — grows by that work, never by a call's garbage, and a later
 * round shows the call alone; a box a call is 16 bytes in every round, so it runs them all and
 * fails. A round a collection ran in counts for nothing (`GCProfiler`): it freed what the round
 * made — an early round, still running unoptimised code, may make more than a young space holds —,
 * so the round a proof stands on ran none.
 */
function allocated(frame: () => void, bound: number) {
  const gc = gcOf()
  let least = Infinity,
    rounds = 0
  for (let k = 0; k < WARM; k++) frame()
  while (rounds < MOST_ROUNDS && !(least < bound)) {
    rounds++
    gc()
    const profiler = new GCProfiler()
    profiler.start()
    const before = process.memoryUsage().heapUsed
    for (let k = 0; k < MEASURED; k++) frame()
    const grown = (process.memoryUsage().heapUsed - before) / MEASURED
    if (profiler.stop().statistics.length === 0) least = Math.min(least, grown)
  }
  return { least, rounds }
}

test('a world with no clip playing advances its mixers allocating nothing', () => {
  const scene = new Object3D(),
    box = new Object3D()
  box.name = 'box'
  scene.add(box)
  // A mixer made and stopped: one a scene holds while nothing plays.
  const clip = animation.clip('slide', 1, [animation.numberTrack('box.position.x', [0, 1], [0, 1])])
  animation.createMixer(scene).clipAction(clip).play().stop()
  let active = false
  const { least, rounds } = allocated(() => {
    active = advanceMixers(scene, 1 / 60) || active
  }, 2)
  assert.equal(active, false, 'nothing played')
  assert.ok(least < 2, `${least} bytes a frame, the least of ${rounds} rounds`)
})

test('a frame’s walk of the mixers that read no view leaves its record as it found it', () => {
  const { least, rounds } = allocated(() => {
    holdWalk(true)
    holdWalk(false)
  }, 2)
  assert.ok(least < 2, `${least} bytes a walk, the least of ${rounds} rounds`)
})

test('a mixer playing layers over its base, masked, additive and fading, updates allocating nothing', () => {
  installRich()
  const root = new Object3D(),
    mixer = new Mixer(root)
  // Each its own clip of the root's render order, most at a weight no small integer holds: one a
  // call took by value where the optimiser did not inline it would be boxed each update.
  const action = (layer: number, top: number) => {
    const track = animation.numberTrack('.renderOrder', [0, 1], [0, top])
    const made = mixer.clipAction(animation.clip(`layer ${layer} to ${top}`, 1, [track]))
    made.layer = layer
    return made
  }
  // The base short of its whole weight, topped up by the rest under the layers (`foldOver`).
  action(0, 10).play().weight = 0.6
  action(1, 20).play()
  action(2, 30).play()
  const masked = action(1, 40).play()
  masked.trackWeights = [0.5]
  masked.weight = 0.8
  // An additive action of the base fading in, slowly enough to fade all along.
  const added = action(0, 5)
  added.blendMode = 'additive'
  added.fadeIn(1e6)
  const { least, rounds } = allocated(() => void mixer.update(1 / 60), 2)
  assert.ok(least < 2, `${least} bytes an update, the least of ${rounds} rounds`)
  assert.ok(root.renderOrder > 0, 'its layers played')
  assert.ok(added._fade > 0 && added._fade < 1, 'the additive one fading in')
})

test('a world playing clips and an animation bank advances them allocating nothing', () => {
  const scene = new Object3D()
  const node = () => {
    const made = new Object3D()
    scene.add(made)
    return made
  }
  const play = (mixer: Mixer, top: number, weight: number) => {
    const track = animation.numberTrack('.renderOrder', [0, 1], [0, top])
    mixer.clipAction(animation.clip(`to ${top}`, 1, [track])).play().weight = weight
  }
  // One action alone at its whole weight (`#updateAlone`); two blended short of it, topped up by
  // the rest (the plain update's `sampleTracks`).
  const alone = node(),
    blended = node()
  play(new Mixer(alone), 10, 1)
  const two = new Mixer(blended)
  play(two, 20, 0.5)
  play(two, 30, 0.25)
  // A bank's clock owned under the scene, a looping track and one held at its end.
  const bake = { joints: 1, frames: 31, inverseAt: 0, keysAt: 12, rate: 30 },
    item = { bake: 0, minScreenSize: 0, bounds: new Float64Array(6), mesh: 0 }
  const banks: DecodedBanks = {
    bakes: [bake],
    items: [
      { ...item, looping: true, position: 0.25, playRate: 1.5 },
      { ...item, looping: false, position: 0, playRate: 0.75 },
    ],
    pool: new Float32Array(0),
  }
  const clock = createBankClock(banks)
  clock.own(node())
  // Every frame alike, none rarer than another: a box once in eight frames is past the bound.
  const { least, rounds } = allocated(() => void advanceMixers(scene, 1 / 60), 2)
  assert.ok(least < 2, `${least} bytes a frame, the least of ${rounds} rounds`)
  assert.ok(alone.renderOrder > 0 && blended.renderOrder > 0, 'its clips played')
  assert.ok(clock.time[0] > 0, 'its bank played')
})

test('a graph driving a blend space and its ways, told its events, updates allocating nothing', () => {
  const root = new Object3D(),
    mixer = new Mixer(root)
  const clip = (name: string, duration: number, moments: ClipMoments) =>
    animation.clip(name, duration, [animation.numberTrack('.renderOrder', [0, 1], [0, 9])], moments)
  const feet = (left: number, right: number) => [
    { name: 'L', time: left },
    { name: 'R', time: right },
  ]
  const walk = clip('walk', 1, {
    markers: feet(0.25, 0.75),
    events: [
      { name: 'step', time: 0.25 },
      { name: 'stride', time: 0.5, duration: 0.25 },
    ],
  })
  const run = clip('run', 0.6, { markers: feet(0.1, 0.4), events: [{ name: 'step', time: 0.1 }] })
  // A pace of 2 for 90 updates, then of 0 for 90: the blend of a walk and a run, the run following
  // the walk on their feet (`markerSync`), at a speed a parameter takes; then the idle, entered once
  // the move's lap ends (`atEnd`, its time left read each update), cross-faded both ways.
  let beat = 0
  const graph = createGraph(mixer, {
    parameters: { pace: () => (beat < 90 ? 2 : 0), gait: 1.25 },
    states: {
      idle: { clip: clip('idle', 2, {}) },
      move: {
        blend: {
          x: 'pace',
          samples: [
            { clip: walk, x: 1 },
            { clip: run, x: 3, speed: 0.9 },
          ],
        },
        speedFrom: 'gait',
      },
    },
    transitions: [
      { from: 'idle', to: 'move', when: [{ param: 'pace', op: '>', value: 0.5 }] },
      { from: 'move', to: 'idle', atEnd: true, when: [{ param: 'pace', op: '<=', value: 0.5 }] },
    ],
  })
  let told = 0,
    entered = 0
  graph.onEvent = graph.onEventEnd = () => void told++
  graph.onEnter = () => void entered++
  // Half a box an update, wider than the others' bound: the ways, taken twice in 180 updates, are
  // code V8 may leave unoptimised, where each number it computes is a box — 0.4 to 2.2 bytes an
  // update once settled, the ways included; a box an update, 16 bytes, is twice the bound.
  const { least, rounds } = allocated(() => {
    beat = beat === 179 ? 0 : beat + 1
    mixer.update(1 / 60)
  }, 8)
  assert.ok(least < 8, `${least} bytes an update, the least of ${rounds} rounds`)
  assert.ok(told > 0 && entered > 0, `told ${told}, entered ${entered}`)
})
