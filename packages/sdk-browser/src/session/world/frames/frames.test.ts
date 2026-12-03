import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldFrames, NOT_DRAWN } from './frames.ts'
import { checkFixedTimeStep } from '../../interactiveOptions.ts'
import { createExplorerMetrics } from '../../../diagnostic/world/metrics.ts'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { MeasuredWorldOptions } from '../../options.ts'
import type { Engine } from '../../engine/types.ts'
import type { PageStreaming } from '../../../geometry/streaming/pageStreamer.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Mixer } from '../../../../../sdk-core/src/world/animation/index.ts'
import { installRich } from '../../../../../sdk-core/src/world/animation/kit.fixture.ts'

test('a frame after a pause spans one interval the loop ran, a late one its own', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames(),
    scene = new Object3D()
  const deltas: number[] = []
  frames.add((frame) => deltas.push(frame.delta))
  // What a step lived, as its early hooks are told it.
  let stepped = Number.NaN
  frames.before(({ delta }) => void (stepped = delta))
  for (const at of [1500, 1516, 1532]) {
    now = at
    frames.dispatch({ ...NOT_DRAWN })
  }
  // The first frame spans nothing; the running loop's own interval is kept as measured.
  assert.deepEqual(deltas, [0, 0.016, 0.016])
  now = 6532 // Five seconds of a still scene, or of a hidden tab.
  frames.step(null, scene)
  now = 11532
  frames.step(null, scene)
  assert.equal(stepped, 0.016)
  frames.dispatch({ ...NOT_DRAWN })
  // The frame drawn is told what both steps since the last one integrated, each bounded.
  assert.equal(deltas.at(-1), 0.032)
  // A frame three intervals late is a miss of a running loop, not a pause: its time is lived.
  now = 11580
  frames.dispatch({ ...NOT_DRAWN })
  assert.equal(deltas.at(-1), 0.048)
})

test('the world clock sums the seconds the steps integrated: a pause of the loop is one interval', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames(),
    scene = new Object3D()
  assert.equal(frames.clock[0], 0, 'nothing integrated before the first step')
  for (const at of [1000, 1016, 1032]) {
    now = at
    frames.step(null, scene)
    frames.dispatch({ ...NOT_DRAWN })
  }
  assert.equal(frames.clock[0], 0.032)
  // Five seconds the loop slept — a hidden tab, a still scene — are one running interval of the
  // world's time, not five seconds: what adapts on the clock never jumps over them.
  now = 6032
  frames.step(null, scene)
  assert.equal(frames.clock[0], 0.048)
  // A step read again within the display frame advances nothing.
  frames.step(null, scene)
  assert.equal(frames.clock[0], 0.048)
})

test('a world on a fixed time step lives the step each frame, whatever the wall clock', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames(undefined, 20),
    scene = new Object3D()
  const seen: number[][] = []
  frames.add((frame) => seen.push([frame.delta, frame.time]))
  // A loop that runs late, a pause of five seconds, two frames in one display frame: each frame
  // lives the step all the same.
  for (const at of [1000, 1016, 1100, 6100, 6100]) {
    now = at
    frames.step(null, scene)
    frames.dispatch({ ...NOT_DRAWN })
  }
  assert.deepEqual(seen, [
    [0, 0],
    [0.02, 0.02],
    [0.02, 0.04],
    [0.02, 0.06],
    [0.02, 0.08],
  ])
  // The time is the steps counted times the step, never a sum that drifts: an hour of sixtieths is
  // an hour, within the step's own rounding.
  const sixtieths = createWorldFrames(undefined, 1000 / 60)
  for (let frame = 0; frame <= 60 * 3600; frame++) sixtieths.step(null, scene)
  assert.ok(Math.abs(sixtieths.clock[0] - 3600) < 1e-9, `${sixtieths.clock[0]}`)
})

test('a fixed time step is a finite number of milliseconds above zero', () => {
  for (const step of [0, -1, Number.NaN, Infinity])
    assert.throws(() => checkFixedTimeStep(step), { code: 'INVALID_FIXED_TIME_STEP' })
  for (const step of [undefined, 1000 / 60]) checkFixedTimeStep(step)
})

test('the controllers integrate from step to step, the render time included', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames()
  const stepped: number[] = []
  const controls = { autoUpdate: true, update: (delta: number) => void stepped.push(delta) }
  for (const at of [1000, 1016, 1032]) {
    now = at
    frames.step(controls, new Object3D())
    now = at + 5 // The frame renders for 5 ms before it is dispatched.
    frames.dispatch({ ...NOT_DRAWN })
  }
  assert.deepEqual(stepped, [0, 0.016, 0.016])
})

test('a frame steps the controls, then the before hooks, then draws, then the after hooks', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames()
  const scene = new Object3D(),
    eye = new Object3D(),
    body = new Object3D()
  scene.add(body)
  const order: string[] = []
  const controls = {
    autoUpdate: true,
    update(delta: number) {
      order.push('controls')
      eye.position.x += delta
    },
  }
  // The body rides the eye: placed ahead of the frame, it is drawn at the pose of this frame.
  const stop = frames.before(({ delta }) => {
    order.push(`before ${delta}`)
    body.position.copy(eye.position)
  })
  frames.add(() => order.push('after'))
  const drawn: number[] = []
  for (const at of [1000, 1016]) {
    now = at
    frames.step(controls, scene)
    drawn.push(body.position.x - eye.position.x)
    order.push('draw')
    frames.dispatch({ ...NOT_DRAWN })
  }
  assert.deepEqual(drawn, [0, 0])
  assert.equal(eye.position.x, 0.016)
  assert.deepEqual(order.slice(0, 8), [
    ...['controls', 'before 0', 'draw', 'after'],
    ...['controls', 'before 0.016', 'draw', 'after'],
  ])
  // A page that takes the controller's step is never stepped by the loop; a removed hook stops.
  controls.autoUpdate = false
  stop()
  order.length = 0
  frames.step(controls, scene)
  assert.deepEqual(order, [])
})

test('a frame sets the physics’ time before the controller moves, and runs the physics after', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const frames = createWorldFrames()
  const order: string[] = []
  const controls = { autoUpdate: true, update: () => void order.push('controls') }
  const physics = {
    time: (seconds: number) => void order.push(`time ${seconds}`),
    frame: () => (order.push('physics'), false),
  }
  // A camera a page's hook follows a body with (a chase camera) reads the body where this frame
  // draws it: between its two steps, after the physics drew it, never the frame before's pose.
  frames.before(() => void order.push('before'))
  frames.step(controls, new Object3D(), physics)
  now = 1016
  frames.step(controls, new Object3D(), physics)
  // The character the controller moves is drawn at the time the bodies then are.
  assert.deepEqual(order, [
    ...['time 0', 'controls', 'physics', 'before'],
    ...['time 0.016', 'controls', 'physics', 'before'],
  ])
})

test('a camera on an arm is placed after the frame’s clips and physics drew what it hangs from, before the hooks', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  installRich()
  const frames = createWorldFrames()
  const order: string[] = []
  // A clip played in the scene from now on: its event at its start is heard as the mixers advance.
  const scene = new Object3D(),
    clip = animation.clip('cue', 1, [], { events: [{ time: 0, name: 'cue' }] })
  const cue = () => {
    const root = new Object3D()
    scene.add(root)
    const action = new Mixer(root).clipAction(clip)
    action.onEvent = () => void order.push('clips')
    action.play()
  }
  const controls = {
    autoUpdate: true,
    update: () => void order.push('controls'),
    place: () => void order.push('place'),
    eyes: () => true,
  }
  // The physics streams around the avatar in hand: the controls' eyes are handed to it.
  const physics = {
    time() {},
    frame: (eyes?: unknown) => (order.push(eyes === controls.eyes ? 'physics' : 'blind'), false),
  }
  frames.before(() => void order.push('before'))
  // The first frame spans nothing; the next lives the time a clip's event is crossed in.
  frames.step(controls, scene, physics)
  order.length = 0
  now = 1016
  cue()
  frames.step(controls, scene, physics)
  assert.deepEqual(order, ['controls', 'clips', 'physics', 'place', 'before'])
  // A page that takes the step places its camera itself, in its own `update`.
  controls.autoUpdate = false
  order.length = 0
  now = 1032
  cue()
  frames.step(controls, scene, physics)
  assert.deepEqual(order, ['clips', 'physics', 'before'])
})

test('the GPU frame time the engine measured reaches the page hook; an unmeasured one reads null', () => {
  // The host's own path, without a browser: the engine's `metrics()`, copied key by key through
  // `ENGINE_METRIC_KEYS` into the host sample, dispatched to the world's frame hook.
  const streamer = {
    stats: () => ({
      evictions: 0,
      loaded: 0,
      bytesRead: 0,
      requested: 0,
      loading: 0,
      hits: 0,
      misses: 0,
    }),
  } as unknown as PageStreaming
  let published: object = {}
  const engine = { metrics: () => published } as unknown as Engine
  const { metricsScratch, fillMetrics } = createExplorerMetrics(
    engine,
    {} as ClusterManifest,
    {} as MeasuredWorldOptions,
    streamer,
    0,
    0,
    () => ({
      loaded: 0,
      pageBytesRead: 0,
      streamingError: null,
      renderSize: null,
      effectBytes: 0,
      gpu: { frameMs: null, passes: null },
    }),
  )
  const frames = createWorldFrames()
  const seen: (number | null | undefined)[] = []
  frames.add((frame) => seen.push(frame.metrics.gpuFrameMs))
  for (const frame of [{ gpuFrameMs: 3.2 }, {}]) {
    published = frame
    fillMetrics()
    frames.dispatch(metricsScratch)
  }
  assert.deepEqual(seen, [3.2, null])
})

test('before the first frame every metric key is there: the totals zero, every measure null', () => {
  const zero = new Set(['cpuFrameMs', 'pageLoads', 'pageBytesRead'])
  assert.ok(Object.isFrozen(NOT_DRAWN))
  for (const [key, value] of Object.entries(NOT_DRAWN))
    assert.equal(value, zero.has(key) ? 0 : null, key)
  for (const key of [
    'displayRefreshMs',
    'gpuPassMs',
    'shadowPagedMapLights',
    'textureResidentBytes',
  ])
    assert.ok(Object.hasOwn(NOT_DRAWN, key), `${key} held before any frame`)
})
