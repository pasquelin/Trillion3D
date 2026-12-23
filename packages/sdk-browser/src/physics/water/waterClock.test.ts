// The water's one time (`waterRun`, `clocked`): it runs with the world's frames with no physics, on
// the simulation's clock with one, from where it stood as a session opens or ends; it stands with
// the world's clock, the simulation's pause, and where no view shows it move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { liveOptions } from '../session/liveOptions.fixture.ts'
import type { JoltModule } from '../joltModule.ts'
import { loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import type { WaterSight } from './waterCarry.ts'
import { createWaterStep } from './water.ts'

const DT = 1 / 60
const SEA = {
  level: 0,
  waves: [{ direction: [1, 0.5] as const, wavelength: 7, amplitude: 0.5, steepness: 0.5 }],
}
type Physics = ReturnType<typeof worldPhysicsAlone>

/** `physics` given the sea and, in `scene`, a sheet its surface carries. */
function drawnSea(physics: Physics, scene: Group) {
  physics.handle.water = SEA as never
  const sheet = new Mesh(plane(28, 20, 4, 4), new Material('meshStandard'))
  scene.add(sheet)
  sheet.waves = physics.handle.waterSurface!
  return sheet
}

/** A world of a drawn sea and no physics; `frame` lives a frame `seconds` after the last. */
function dry(sight?: WaterSight) {
  const scene = new Group()
  const physics = worldPhysicsAlone(
    { invalidate() {}, explorer: null },
    scene,
    () => new Camera('perspective'),
    undefined,
    sight,
  )
  const sheet = drawnSea(physics, scene)
  const frame = (seconds = DT) => (physics.time(seconds), physics.frame())
  return { physics, sheet, frame, time: () => physics.handle.waterSurface!.time }
}

const near = (value: number, expected: number, what: string) =>
  assert.ok(Math.abs(value - expected) < 1e-9, `${what}: ${value}, not ${expected}`)

test('with no physics, the water’s time advances with the frames, and asks the next', () => {
  const { sheet, frame, time } = dry()
  for (let n = 1; n <= 3; n++) {
    assert.equal(frame(), true, 'the next frame asked')
    near(sheet.waves!.time, n * DT, 'the surface the mesh holds')
  }
  near(time(), 3 * DT, 'the surface the page reads')
})

test('with no physics, a pause stands the water and a slow motion slows it', () => {
  const { physics, frame, time } = dry()
  frame()
  physics.hold(true)
  assert.equal(frame(0), false, 'the world paused: no frame asked')
  physics.hold(false)
  physics.handle.paused = true
  assert.equal(frame(), false, 'the water held by the page: no frame asked')
  near(time(), DT, 'and its time stands')
  physics.handle.paused = false
  physics.handle.timeScale = 0.25
  assert.equal(frame(), true)
  near(time(), 1.25 * DT, 'a quarter of a frame')
})

test('water no view shows asks no frame, its time on at each one lived: the page reads its height', () => {
  let shown = true
  const { frame, time } = dry(() => shown)
  frame()
  shown = false
  assert.deepEqual([frame(), frame()], [false, false])
  near(time(), 3 * DT, 'out of view')
  shown = true
  assert.equal(frame(), true)
  near(time(), 4 * DT, 'in view again')
})

test('water set again starts at 0 s; a world of no water asks nothing', () => {
  const { physics, frame, time } = dry()
  frame()
  physics.handle.water = SEA as never
  assert.equal(time(), 0)
  physics.handle.water = null
  assert.equal(frame(), false)
})

test('drawn water and buoyancy read one time: running, slowed and paused', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics } = world
    const sheet = drawnSea(physics, world.scene)
    // The worker's own water, set as the page tells it: what buoyancy reads at a step.
    const worker = createWaterStep()
    const set = world.sent
      .flatMap(({ message }) => (message.type === 'water' ? [message] : []))
      .at(-1)!
    worker.set(set.water, set.at)
    const jolt = {
      water: () => new Uint32Array(0),
      planes: () => new Uint32Array(0),
      step: () => 0,
    } as unknown as JoltModule
    const buoyancyAt = (step: number) => {
      worker.step(jolt, null, DT, step)
      return worker.surface(3, 2)!
    }
    const drawn = () => sheet.waves!.height(3, 2)
    for (let n = 0; n < 5; n++) world.frame(DT)
    near(drawn(), buoyancyAt(3), 'running: the step the frame draws')
    physics.handle.timeScale = 0.5
    world.frame(DT)
    world.frame(DT)
    world.frame(DT) // drawn a step on: two halves
    near(drawn(), buoyancyAt(5), 'slowed')
    physics.handle.paused = true
    world.frame(DT)
    const stood = drawn()
    world.frame(DT)
    assert.equal(drawn(), stood, 'paused')
  } finally {
    world.restore()
  }
})

test('a session opened or ended on the way: the water goes on from where it was drawn', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics } = world
    physics.handle.enabled = false
    const { waves } = drawnSea(physics, world.scene)
    for (let n = 0; n < 7; n++) world.frame(DT)
    let last = waves!.time
    near(last, 7 * DT, 'alone')
    /** `count` frames, none of which draws the water behind, nor past a frame ahead. */
    const unbroken = (count: number, what: string) => {
      for (let n = 0; n < count; n++) {
        world.frame(DT)
        const step = waves!.time - last
        assert.ok(step > -1e-9 && step < DT + 1e-9, `${what}: ${step} s at frame ${n}`)
        last = waves!.time
      }
    }
    physics.handle.enabled = true
    unbroken(2, 'while the session loads')
    near(last, 9 * DT, 'running on meanwhile')
    await loaded()
    assert.ok(physics.session())
    unbroken(6, 'opened')
    near(last, 14 * DT, 'the session’s first frame drawn where the last was')
    physics.handle.enabled = false
    unbroken(3, 'ended')
    near(last, 17 * DT, 'alone again')
  } finally {
    world.restore()
  }
})

test('water no waves carry runs on the one time: alone, then the sea’s once the page sets it', () => {
  const scene = new Group()
  let asked = 0
  const physics = worldPhysicsAlone(
    { invalidate: () => void asked++, explorer: null },
    scene,
    () => new Camera('perspective'),
    undefined,
    () => true,
  )
  const pond = new Mesh(plane(4, 4), new Material('meshStandard'))
  scene.add(pond)
  const frame = () => (physics.time(DT), physics.frame())
  const { surface, hold } = scene._link!.flatWater!
  assert.equal(frame(), false, 'none drawn: no frame asked')
  asked = 0
  assert.equal(scene._link!.flatWater!.sea, null)
  hold(pond)
  hold(pond)
  assert.equal(asked, 1, 'the frame that moves it, asked once')
  assert.equal(frame() && frame(), true)
  near(surface.time, 2 * DT, 'the frames that drew it')
  physics.handle.paused = true
  assert.equal(frame(), false)
  near(surface.time, 2 * DT, 'paused')
  physics.handle.paused = false
  physics.handle.water = SEA as never
  frame()
  near(surface.time, physics.handle.waterSurface!.time, 'the sea’s')
  assert.equal(scene._link!.flatWater!.sea, physics.handle.waterSurface)
  physics.handle.water = null
  assert.equal(scene._link!.flatWater!.sea, null, 'no water of the world’s')
  assert.equal(frame(), true, 'the sea gone, it goes on')
  near(surface.time, 2 * DT, 'from there')
  scene.remove(pond)
  assert.equal(frame(), false, 'out of the world')
})
