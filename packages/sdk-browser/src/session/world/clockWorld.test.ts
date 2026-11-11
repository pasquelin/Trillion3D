// A world that draws, on the mock device, its clock paused (`world.clock`, Unreal's paused world):
// its frames are still drawn as its camera moves, while its time, its clip and its particles stand;
// its physics hears each pause and resume; resumed, they go on from where they stood. A headless
// world ticks the same clock.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { animation } from '../../../../sdk-core/src/world/animation/family.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { headless } from '../../api/headlessFamily.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { worldPartsOf } from './session.ts'
import { createWorld, type World } from './world.ts'

/** Each frame lives 10 ms of real time. */
const STEP_MS = 10

/** A world that draws: `createWorld` on a mock device, its page leading it, disposed after `t`. */
function drawingWorld(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const options = { interactive: false, device: gpu.device, fixedTimeStep: STEP_MS }
  const world = createWorld(canvasOf(gpu.device), options)
  t.after(() => world.dispose())
  return world
}

/** `world`'s scene given a box sliding a metre a second on a clip; each frame's time, verdict and
 *  the box's place, as its hooks hear them. */
function scripted(world: World) {
  const log: { time: number; verdict: FrameVerdict | null; x: number }[] = []
  const box = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  box.name = 'box'
  const root = object.group()
  root.add(box)
  const slide = animation.clip('slide', 100, [
    animation.numberTrack('box.position.x', [0, 100], [0, 100]),
  ])
  animation.createMixer(root).clipAction(slide).play()
  world.scene.add(root)
  world.onFrame(({ time, metrics }) =>
    log.push({ time, verdict: metrics.frameVerdict ?? null, x: box.position.x }),
  )
  return log
}

/** One frame asked of `world`, waited for until its hooks heard it. */
async function framed(world: World, log: unknown[]) {
  const heard = log.length
  world.render()
  for (let turn = 0; log.length === heard && turn < 500; turn++) await new Promise(setImmediate)
  assert.ok(log.length > heard, 'the frame was lived')
}

test('a paused world still draws as its camera moves, its time and clip standing', async (t) => {
  const world = drawingWorld(t)
  const log = scripted(world)
  // The physics, off here, heard alone: the frame the clock asks is its own.
  const physics = worldPartsOf(world)!.physics
  const held: boolean[] = []
  physics.hold = (on) => void held.push(on)
  await world.awaitPages()
  for (let k = 0; k < 3; k++) await framed(world, log)
  const stood = log.at(-1)!
  assert.ok(stood.x > 0, 'the clip ran')
  const explorer = worldPartsOf(world)!.runtime.explorer!
  const asked = t.mock.method(explorer, 'invalidate')
  world.clock.paused = true
  assert.deepEqual(held, [true], 'the physics heard the pause')
  assert.ok(asked.mock.callCount() > 0, 'and a frame was asked')
  const drawn = log.length
  for (let k = 0; k < 5; k++) {
    world.camera.position.x += 1
    await framed(world, log)
  }
  const paused = log.slice(drawn)
  assert.equal(paused.length, 5, 'five frames lived')
  assert.ok(
    paused.every(({ verdict }) => verdict === 'drawn'),
    `each one drawn: ${paused.map(({ verdict }) => verdict)}`,
  )
  assert.ok(
    paused.every(({ time, x }) => time === world.clock.time && x === stood.x),
    'the time and the clip stood',
  )
  world.clock.paused = false
  assert.deepEqual(held, [true, false], 'and the resume')
  await framed(world, log)
  const resumed = log.at(-1)!
  assert.ok(resumed.time > stood.time && resumed.x > stood.x, 'on again from where they stood')
  assert.ok(Math.abs(resumed.x - resumed.time) < 1e-9, 'no second lost nor gained by the clip')
})

test('a headless world ticks its clock: paused, its ticks live no time; dilated, a share', async (t) => {
  const world = (await headless()).createWorld(null, { fixedTimeStep: STEP_MS, interactive: false })
  t.after(() => world.dispose())
  const deltas: number[] = []
  world.beforeFrame(({ delta }) => void deltas.push(delta))
  world.render()
  world.render()
  world.clock.paused = true
  world.render()
  world.clock.paused = false
  world.clock.timeDilation = 0.5
  world.render()
  assert.deepEqual(deltas, [0, 0.01, 0, 0.005])
  assert.equal(world.clock.time, 0.015)
})
