// The world's clock paused stands the physics as its own pause does (`world.clock.paused`, Unreal's
// paused world ticking no physics scene): the session's clock is handed a pause whichever stands
// it, each pause kept apart — the page's own `physics.paused` untouched by the world's —, and the
// steps a page asks by hand are still taken; a frame asked each time; waves held stand too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { plane } from '../../../sdk-core/src/world/geometry/basic.ts'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { worldPhysicsAlone } from './worldPhysics.fixture.ts'
import { clock, physicsState, stands } from './worldPhysicsState.ts'
import type { PhysicsSession } from './session/session.ts'
import { createStepClock } from './step/stepClock.ts'
import { families } from '../session/host/families.ts'

/** A physics state over a session that keeps the clock it is handed and the steps it is asked. */
function held() {
  const s = physicsState(() => {}, new Object3D(), {})
  const told: [paused: boolean, scale: number][] = []
  let asked = 0
  s.session = {
    setClock: (paused: boolean, scale: number) => void told.push([paused, scale]),
    step: (count: number) => void (asked += count),
  } as unknown as PhysicsSession
  return { s, told, asked: () => asked }
}

test("the world's pause stands the simulation, its own pause kept apart", () => {
  const { s, told } = held()
  s.timeScale = 0.5
  s.held = true
  clock(s)
  assert.deepEqual(told.at(-1), [true, 0.5], 'the world paused: the session stands')
  assert.equal(s.paused, false, "the page's pause untouched")
  s.paused = true
  s.held = false
  clock(s)
  assert.deepEqual(told.at(-1), [true, 0.5], 'resumed, the page’s own pause still stands it')
  s.paused = false
  clock(s)
  assert.deepEqual(told.at(-1), [false, 0.5], 'neither: it runs, at its own scale')
  assert.deepEqual([stands(s), ((s.held = true), stands(s))], [false, true])
})

test('a held simulation owes no world second, and takes the steps a page asks', () => {
  const steps = createStepClock(PHYSICS_STEP)
  steps.paused = true // as `setClock` hands it while the world's clock is paused
  assert.equal(steps.frame(0.1), 0, 'a frame of the world owes nothing')
  steps.step(2)
  assert.equal(steps.frame(0), 2, 'the steps asked by hand taken all the same')
  const { s, asked } = held()
  s.held = true
  s.stepping = 3
  clock(s)
  assert.equal(asked(), 3, 'handed to the session while the world is paused')
})

test("the world's physics hears the world's pause, a session started later too: a frame asked at each", async (t) => {
  let frames = 0
  const runtime = { invalidate: () => void frames++, explorer: null }
  const physics = worldPhysicsAlone(runtime, new Object3D(), () => new Camera('perspective'))
  const told: [paused: boolean, scale: number][] = []
  const session = {
    writer: { gravity() {} },
    setClock: (paused: boolean, scale: number) => void told.push([paused, scale]),
    dispose() {},
  }
  t.mock.method(families.physics, 'load', async () => ({ createPhysicsSession: () => session }))
  const before = frames
  physics.hold(true)
  assert.equal(frames, before + 1, 'a frame asked')
  physics.handle.enabled = true
  for (let turn = 0; turn < 20 && !told.length; turn++) await new Promise(setImmediate)
  assert.deepEqual(told, [[true, 1]], 'the session starts standing, the world being paused')
  physics.hold(false)
  assert.deepEqual(told.at(-1), [false, 1], 'and runs once it resumes')
  assert.equal(physics.handle.paused, false, "the page's pause untouched")
  physics.dispose()
})

test("waves a mesh holds ask no frame while the world's clock stands", async (t) => {
  const root = new Object3D()
  root._link = { pose() {}, posed() {}, structure() {}, content() {} } as never
  const physics = worldPhysicsAlone(
    { invalidate() {}, explorer: null },
    root,
    () => new Camera('perspective'),
  )
  const session = {
    writer: { gravity() {} },
    stats: { mainMs: 0 },
    ...{ setClock() {}, setWater() {}, waterTime: () => 0, frame: () => false, dispose() {} },
  }
  t.mock.method(families.physics, 'load', async () => ({ createPhysicsSession: () => session }))
  const swell = { direction: [1, 0.35], wavelength: 11, amplitude: 0.42, steepness: 0.3 }
  physics.handle.water = { level: 0, waves: [swell] } as never
  const held = new Mesh(plane(28, 20, 4, 4), new Material('meshStandard'))
  root.add(held)
  held.waves = physics.handle.waterSurface!
  physics.handle.enabled = true
  for (let turn = 0; turn < 20 && !physics.session(); turn++) await new Promise(setImmediate)
  assert.equal(physics.frame(), true, 'its waves move: the next frame asked')
  physics.hold(true)
  assert.equal(physics.frame(), false, 'the world paused: they stand, no frame asked')
  physics.hold(false)
  assert.equal(physics.frame(), true, 'resumed, they move again')
  physics.dispose()
})
