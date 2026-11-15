// The world's clock (`worldClock.ts`) through the world's own frames (`frames.ts`): paused, no
// clocked part of the world lives a second over thirty frames — a material graph's time, a clip, a
// sequence, a particle pool, the physics, the controller, the frame hooks —, every frame drawn all
// the same and the image's own clock running; dilated, each lives the dilation's share of the real
// seconds; a refused value names what it takes.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import { createSequence } from '../../../../../sdk-core/src/world/sequence/sequenceTracks.ts'
import { linear } from '../../../../../sdk-core/src/world/sequence/sequence.fixture.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/kit.fixture.ts'
import { newGraphClocks, takeGraphClocks } from '../../../materials/graph/clocks.ts'
import { createParticleSet } from '../../../modules/particles/engine.ts'
import { createWorldFrames, NOT_DRAWN } from './frames.ts'

/** Each frame lives 10 ms of real time. */
const STEP_MS = 10

/** A world's frames on a fixed step, every clocked part of a world in them: a clip sliding a node a
 *  metre a second, a sequence whose head a track writes, a particle pool spawning, a physics and a
 *  controller that sum the seconds they are given, hooks before and after. `frame` steps and draws
 *  one, returning whether it asks for the next; `lived` reads what each part lived. */
function clocked(t: TestContext) {
  t.mock.method(performance, 'now', () => 1000)
  const frames = createWorldFrames(undefined, STEP_MS),
    clock = frames.worldClock
  const scene = new Object3D(),
    box = new Object3D()
  box.name = 'box'
  scene.add(box)
  const slide = animation.clip('slide', 100, [
    animation.numberTrack('box.position.x', [0, 100], [0, 100]),
  ])
  animation.createMixer(scene).clipAction(slide).play()
  const written = { x: 0 }
  const sequence = createSequence(scene, {
    end: 100,
    tracks: [
      { kind: 'number', target: written, property: 'x', channel: linear([0, 0], [100, 100]) },
    ],
  })
  sequence.play()
  const pool = new ParticleEmitter({ capacity: 64, rate: 30, lifetime: 1, seed: 1 }).pool
  let asked = 0
  const hooks = { quality: { get: () => 'max' as const }, clock, invalidate: () => void asked++ }
  const particles = createParticleSet(
    [],
    { ...hooks, beforeFrame: frames.before, onFrame: frames.add, release() {} },
    true,
  )
  particles.life.start()
  particles.declare(pool)
  const physics = {
    seconds: 0,
    time: (s: number) => void (physics.seconds += s),
    frame: () => false,
  }
  const controls = {
    autoUpdate: true,
    seconds: 0,
    update: (s: number) => void (controls.seconds += s),
  }
  const told = { before: 0, ahead: 0, after: 0, time: 0, drawn: 0 }
  frames.before(({ delta, time }) => {
    told.before += delta
    told.ahead = time
  })
  frames.add(({ delta, time }) => {
    told.after += delta
    told.time = time
    told.drawn++
  })
  const metrics = { ...NOT_DRAWN }
  const frame = () => {
    const next = frames.step(controls, scene, physics)
    frames.dispatch(metrics)
    return next
  }
  const material = newGraphClocks()
  const lived = () => {
    takeGraphClocks(material, frames.clock)
    return {
      material: material.time,
      clip: box.position.x,
      sequence: sequence.time,
      particles: pool.pending,
      physics: physics.seconds,
      controller: controls.seconds,
      before: told.before,
      ahead: told.ahead,
      after: told.after,
      time: told.time,
    }
  }
  return { frames, clock, frame, lived, pool, told, asked: () => asked }
}

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${what}: ${actual} ≠ ${expected}`)

test("a paused world's frames move none of its clocked parts, and each is still drawn", (t) => {
  const world = clocked(t)
  for (let k = 0; k < 6; k++) world.frame()
  const held = world.lived(),
    drawn = world.told.drawn,
    real = world.frames.real[0]
  for (const [part, seconds] of Object.entries(held)) close(seconds, 0.05, `${part} ran first`)
  world.clock.paused = true
  for (let k = 0; k < 30; k++) assert.equal(world.frame(), false, `frame ${k} asks no other`)
  assert.deepEqual(world.lived(), held, 'thirty frames, not a second lived by any part')
  assert.equal(world.told.drawn, drawn + 30, 'every frame drawn, its hooks told')
  close(world.frames.real[0] - real, 0.3, "the image's own clock ran on")
  assert.equal(world.pool.moving, false, 'the pool holds the image: none born, none moved')
  const asked = world.asked()
  world.frame()
  assert.equal(world.asked(), asked, 'nor asks a frame')
  world.clock.paused = false
  assert.equal(world.frame(), true, 'resumed, the clip asks the next')
  for (let k = 0; k < 4; k++) world.frame()
  for (const [part, seconds] of Object.entries(world.lived()))
    close(seconds, 0.1, `${part} went on from where it stood`)
})

test('a dilated world lives the dilation’s share of every real second, in every clocked part', (t) => {
  const plain = clocked(t),
    slow = clocked(t)
  slow.clock.timeDilation = 0.25
  for (let k = 0; k < 41; k++) [plain, slow].forEach((world) => world.frame())
  const [lived, slowed] = [plain.lived(), slow.lived()]
  for (const [part, seconds] of Object.entries(lived)) {
    close(seconds, 0.4, `${part} at its pace`)
    close(slowed[part as keyof typeof slowed], 0.1, `${part} at a quarter of it`)
  }
  close(slow.frames.real[0], plain.frames.real[0], 'the real seconds the same')
  // Changed on the way, the time already lived is kept: the next seconds at the new pace.
  slow.clock.timeDilation = 2
  for (let k = 0; k < 10; k++) slow.frame()
  for (const [part, seconds] of Object.entries(slow.lived()))
    close(seconds, 0.3, `${part} twice as fast from there`)
})

test('on the display’s clock, a slow world’s loop is still judged on its real intervals', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames(),
    scene = new Object3D(),
    metrics = { ...NOT_DRAWN, displayRefreshMs: 1000 / 120 }
  frames.worldClock.timeDilation = 0.1
  for (let k = 0; k < 240; k++) {
    now = 1000 + (k * 1000) / 120
    frames.step(null, scene)
    frames.dispatch(metrics)
  }
  // Two seconds of a 120 Hz display: no frame read as a pause of the loop, none of its time lost.
  close(frames.real[0], 239 / 120, 'the real seconds lived, every interval of them')
  close(frames.clock[0], 23.9 / 120, 'a tenth of them the world’s')
})

test('the clock refuses by name what it does not take, and tells each change once', (t) => {
  const { clock } = clocked(t)
  const heard: [boolean, number][] = []
  const stop = clock.onChange((one) => heard.push([one.paused, one.timeDilation]))
  for (const dilation of [0, 0.00009, 21, Number.NaN, Infinity, '1'])
    assert.throws(
      () => (clock.timeDilation = dilation as number),
      {
        name: 'TypeError',
        message: /world\.clock\.timeDilation must be a number from 0\.0001 to 20/,
      },
      String(dilation),
    )
  assert.throws(() => (clock.paused = 1 as never), /world\.clock\.paused must be true or false/)
  assert.deepEqual(heard, [], 'nothing refused was told')
  clock.timeDilation = 0.0001
  clock.timeDilation = 20
  clock.paused = true
  clock.paused = true
  clock.timeDilation = 20
  stop()
  clock.paused = false
  assert.deepEqual(heard, [
    [false, 0.0001],
    [false, 20],
    [true, 20],
  ])
})

test('a world that never pauses lives its real seconds to the bit, and pays nothing a frame', (t) => {
  const world = clocked(t)
  let told = 0
  world.clock.onChange(() => told++)
  const deltas: number[] = []
  world.frames.before(({ delta }) => void deltas.push(delta))
  for (let k = 0; k < 1000; k++) {
    world.frame()
    assert.ok(Object.is(world.frames.clock[0], world.frames.real[0]), `frame ${k}: the same time`)
  }
  assert.ok(
    deltas.slice(1).every((delta) => Object.is(delta, STEP_MS / 1000)),
    'each frame handed the step itself',
  )
  assert.equal(told, 0, 'no change told')
})

test('a world on a fixed step reads its waits on its real seconds, a paused world’s too; one on the wall clock reads the wall clock', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const frames = createWorldFrames(undefined, STEP_MS),
    scene = new Object3D()
  frames.worldClock.paused = true
  for (let k = 0; k < 4; k++) frames.step(null, scene)
  assert.equal(frames.quietClock?.[0], 3 * STEP_MS, 'three steps after the first, paused, in place')
  assert.equal(frames.clock[0], 0, 'the world’s time stood')
  assert.equal(createWorldFrames().quietClock, undefined)
})

test('a paused or dilated world hands its hooks the real seconds apart, and steps a controller on the real time by them', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  /** Ten frames of a world paused, then ten at a dilation of 0.25, stepping a controller on the
   *  real time or not; what it and the hooks were handed. */
  const run = (realTime: boolean) => {
    const frames = createWorldFrames(undefined, STEP_MS),
      scene = new Object3D()
    const controller = { autoUpdate: true, realTime, paused: 0, slowed: 0, at: 'paused' as string }
    const stepped = {
      ...controller,
      update: (s: number) => void (stepped[stepped.at as 'paused' | 'slowed'] += s),
    }
    const told = { before: 0, after: 0, world: 0 }
    frames.before(({ realDelta }) => void (told.before += realDelta))
    frames.add(({ delta, realDelta }) => {
      told.after += realDelta
      told.world += delta
    })
    const frame = () => (frames.step(stepped, scene), frames.dispatch({ ...NOT_DRAWN }))
    frame()
    frames.worldClock.paused = true
    for (let k = 0; k < 10; k++) frame()
    frames.worldClock.paused = false
    frames.worldClock.timeDilation = 0.25
    stepped.at = 'slowed'
    for (let k = 0; k < 10; k++) frame()
    return { stepped, told }
  }
  const viewer = run(true),
    pawn = run(false)
  close(viewer.stepped.paused, 0.1, 'a viewer moves while the world is paused')
  close(viewer.stepped.slowed, 0.1, 'and at the real pace whatever the dilation')
  close(pawn.stepped.paused, 0, 'a pawn stands with the world')
  close(pawn.stepped.slowed, 0.025, 'and slows with it')
  for (const { told } of [viewer, pawn]) {
    close(told.before, 0.2, 'the before hooks told the real seconds')
    close(told.after, 0.2, 'the after hooks too')
    close(told.world, 0.025, 'their `delta`, the world’s')
  }
})
