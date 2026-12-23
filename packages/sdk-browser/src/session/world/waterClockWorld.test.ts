// A world that draws, on the mock device, with no physics: its thin water moves with its frames and
// asks the next while a view shows it move (`waterSight.ts`), no line of the page's; paused, it
// stands; out of view, flat, or in a world of none, the still view is held.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { headless } from '../../api/headlessFamily.ts'
import { worldPartsOf } from './session.ts'
import type { World } from './world.ts'
import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import { FRAME_MS } from './restyle.fixture.ts'
import { drawingWorld, framed, pageWorld, quietPage, STEP_MS } from './drawingWorld.fixture.ts'

const SWELL = { direction: [1, 0.35] as const, wavelength: 11, amplitude: 0.42, steepness: 0.3 }

/** A sheet of thin water under `world`'s camera, that no waves carry. */
function pond(world: World) {
  const graph = material.graph('surface')
  graph.output('scatteringCoefficients', graph.constant(0.01, 0.02, 0.03))
  const sheet = object.mesh(
    geometry.plane(28, 20, 4, 4),
    material.meshPhysical({ graph, transparent: true }),
  )
  sheet.rotation.x = -HALF_PI
  world.scene.add(sheet)
  world.camera.position.set(0, 3, 12)
  world.camera.lookAt(0, 0, 0)
  return sheet
}

/** That sheet, on the surface of a water of `waves`. */
function lake(world: World, waves: readonly (typeof SWELL)[] = [SWELL]) {
  world.physics.water = { level: 0, waves } as never
  const sheet = pond(world)
  sheet.waves = world.physics.waterSurface!
  return sheet
}

/** A world that ticks its frames and draws none, disposed after `t`. */
async function tickingWorld(t: TestContext) {
  const world = (await headless()).createWorld(null, { fixedTimeStep: STEP_MS, interactive: false })
  t.after(() => world.dispose())
  return world
}

/** `count` frames of `world`: whether the last asks the next, and its water's time. */
function lived(world: World) {
  const log: number[] = []
  world.onFrame(() => void log.push(world.physics.waterSurface?.time ?? Number.NaN))
  return async (count = 1) => {
    for (let n = 0; n < count; n++) await framed(world, log)
    return { asks: worldPartsOf(world)!.state.animating, time: log.at(-1)! }
  }
}

test('thin water in a world without physics moves with the frames, and stands in a paused one', async (t) => {
  const world = drawingWorld(t)
  lake(world)
  assert.equal(world.physics.enabled, false)
  const frames = lived(world)
  const from = await frames(2)
  assert.equal(from.asks, true, 'the next frame asked')
  const on = await frames(3)
  assert.ok(Math.abs(on.time - from.time - (3 * STEP_MS) / 1000) < 1e-9, `${from.time} ${on.time}`)
  world.clock.paused = true
  assert.deepEqual(await frames(2), { asks: false, time: on.time }, 'paused')
  world.clock.paused = false
  world.physics.paused = true
  assert.deepEqual(await frames(2), { asks: false, time: on.time }, 'held by the page')
})

test('a still view the water is behind is drawn once more when asked, then not; back in view, it is at its time', async (t) => {
  const gpu = quietPage(t),
    world = pageWorld(gpu, { fixedTimeStep: STEP_MS })
  t.after(() => world.dispose())
  const sheet = lake(world)
  sheet.position.z = 60
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  world.camera.position.set(0, 0, 5)
  const frames = lived(world)
  /** The images `count` frames draw, each a display's: its span, and its work settled. */
  const images = async (count: number) => {
    const before = gpu.images.length
    for (let n = 0; n < count; n++) {
      await frames()
      await Promise.all([pause(FRAME_MS), worldPartsOf(world)!.runtime.settled()])
    }
    return gpu.images.length - before
  }
  /** Frames led until the view holds: three draw nothing. */
  const settled = async () => {
    for (let n = 0; n < 150; n++) if (!(await images(3))) return true
    return false
  }
  assert.ok(await settled(), 'the view holds, its water out of it')
  const stood = sheet.waves!._drawnTime
  world.camera.position.x += 0.1
  assert.ok((await images(1)) > 0, 'an image asked')
  assert.ok(await settled(), 'then none')
  assert.equal(await images(8), 0)
  assert.equal(sheet.waves!._drawnTime, stood, 'the waves drawn stand')
  assert.ok(sheet.waves!.time > stood + 0.1, 'the time the page reads does not')
  const beside = new WaterSurface(world.physics.water!).setTime(sheet.waves!.time)
  assert.equal(sheet.waves!.height(3, 2), beside.height(3, 2))
  world.camera.position.set(0, 3, 90)
  world.camera.lookAt(0, 0, 60)
  assert.ok((await images(1)) > 0)
  assert.equal(sheet.waves!._drawnTime, sheet.waves!.time, 'the first image back')
})

test('water asks no frame out of view, hidden, undrawn or flat, but for its ripples', async (t) => {
  const world = await tickingWorld(t)
  const sheet = lake(world)
  const frames = lived(world)
  const asks = async () => (await frames()).asks
  assert.equal(await asks(), true)
  world.camera.lookAt(0, 3, 40)
  assert.equal(await asks(), false, 'behind the camera')
  world.camera.lookAt(0, 0, 0)
  sheet.visible = false
  assert.equal(await asks(), false, 'hidden')
  sheet.visible = true
  world.thinWater = { thinWater: false }
  assert.equal(await asks(), false, 'its setting off')
  world.thinWater = { thinWater: true }
  assert.equal(await asks(), true)
  world.physics.water = { level: 0, waves: [] }
  assert.equal(await asks(), false, 'flat')
  world.thinWater = { thinWaterRipples: true }
  assert.equal(await asks(), true, 'rippling')
  world.thinWater = { thinWaterRipplesSpeed: 0 }
  assert.equal(await asks(), false, 'its ripples still')
})

test('a view of the floor alone moves with the light patterns on it', async (t) => {
  const world = await tickingWorld(t)
  lake(world)
  world.camera.position.set(0, -3, 0)
  world.camera.lookAt(0, -9, -1)
  const frames = lived(world)
  assert.equal((await frames()).asks, false, 'the water above, out of view')
  world.thinWater = { thinWaterCaustics: true }
  assert.equal((await frames()).asks, false, 'no sun draws them')
  const sun = light.directional({ intensity: 3 })
  sun.position.set(2, 10, 1)
  sun.castShadow = false
  world.scene.add(sun)
  assert.equal((await frames()).asks, false, 'a sun without shadows')
  sun.castShadow = true
  assert.equal((await frames()).asks, true, 'its patterns in view')
  sun.position.y = -10
  assert.equal((await frames()).asks, false, 'under the horizon')
  sun.position.y = 10
  sun.visible = false
  assert.equal((await frames()).asks, false, 'a hidden sun')
  sun.visible = true
  world.modules.set('shadows', false)
  assert.equal((await frames()).asks, false, 'no shadows')
  world.modules.set('shadows', true)
  world.shadows = { shadowQuality: 0 }
  assert.equal((await frames()).asks, false, 'a quality without them')
  world.shadows = { shadowQuality: 5 }
  assert.equal((await frames()).asks, true)
  world.thinWater = { thinWaterCausticsDepth: 0 }
  assert.equal((await frames()).asks, false, 'patterns that reach no floor')
})

test('a sheet that casts a shadow moves out of view, as its shadow in view does; thin water does not', async (t) => {
  const world = await tickingWorld(t)
  const sheet = lake(world)
  world.camera.lookAt(0, 3, 40)
  const frames = lived(world)
  const asks = async () => (await frames()).asks
  assert.equal(await asks(), false, 'thin')
  sheet.material = material.meshStandard()
  assert.equal(await asks(), false, 'no light')
  const lamp = light.point({ intensity: 3 })
  lamp.castShadow = false
  world.scene.add(lamp)
  assert.equal(await asks(), false, 'a light without shadows')
  lamp.castShadow = true
  assert.equal(await asks(), true, 'a caster')
  world.shadows = { shadowQuality: 0 }
  assert.equal(await asks(), false, 'a quality without shadows')
  world.shadows = { shadowQuality: 5 }
  sheet.material = material.meshStandard({ transparent: true })
  assert.equal(await asks(), false, 'a blended surface')
  sheet.material = [sheet.material, material.meshStandard()] as never
  assert.equal(await asks(), true, 'one of its surfaces casts')
  sheet.material = material.meshStandard()
  sheet.castShadow = false
  assert.equal(await asks(), false, 'casting none')
  sheet.castShadow = true
  sheet.visible = false
  assert.equal(await asks(), false, 'hidden')
})

test('instanced water moves in view of its placements, though its own box is out of it', async (t) => {
  const world = await tickingWorld(t)
  const sheet = lake(world)
  world.scene.remove(sheet)
  const many = object.instanced(sheet.geometry, sheet.material, 2)
  many.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 60))
  many.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, 90))
  many.waves = world.physics.waterSurface!
  world.scene.add(many)
  world.camera.position.set(0, 3, 40)
  world.camera.lookAt(0, 0, 70)
  const frames = lived(world)
  assert.equal((await frames()).asks, true)
  many.setVisibleAt(0, false)
  many.setVisibleAt(1, false)
  assert.equal((await frames()).asks, false, 'none shown')
  many.setVisibleAt(1, true)
  assert.equal((await frames()).asks, true, 'one shown')
  many.count = 0
  assert.equal((await frames()).asks, false, 'none drawn')
})

test('each view is read once a frame, however many sheets of water it leaves out', async (t) => {
  const world = await tickingWorld(t)
  const sheets = [lake(world), lake(world), lake(world)]
  for (const sheet of sheets) sheet.waves = world.physics.waterSurface!
  world.camera.lookAt(0, 3, 40)
  const frames = lived(world)
  await frames()
  const { camera } = world,
    read = camera.matrixWorld.decompose
  let reads = 0
  camera.matrixWorld.decompose = function (...into) {
    reads++
    return read.apply(this, into)
  }
  assert.equal((await frames()).asks, false)
  assert.equal(reads, 1)
})

test('a still view of a world without water is not drawn again', async (t) => {
  const world = drawingWorld(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  const { asks, time } = await lived(world)(3)
  assert.deepEqual([asks, time], [false, Number.NaN])
})

test('thin water without waves ripples on the world’s time, no water set, and stands without ripples', async (t) => {
  const world = drawingWorld(t)
  const sheet = pond(world)
  const frames = lived(world)
  const time = () => sheet._link!.flatWater!.surface.time
  assert.equal((await frames(3)).asks, false, 'nothing moves it')
  assert.equal(time(), 0)
  world.thinWater = { thinWaterRipples: true }
  for (let n = 0; n < 80 && !worldPartsOf(world)!.state.animating; n++) await frames()
  const from = time()
  assert.equal((await frames(3)).asks, true, 'the next frame asked')
  assert.ok(Math.abs(time() - from - (3 * STEP_MS) / 1000) < 1e-9, `${from} ${time()}`)
  assert.equal(sheet.waves, undefined, 'its waves stay absent')
  world.clock.paused = true
  const at = time()
  assert.equal((await frames(2)).asks, false, 'paused')
  assert.equal(time(), at)
  world.clock.paused = false
  world.camera.lookAt(0, 3, 40)
  assert.equal((await frames()).asks, false, 'out of view')
  world.camera.lookAt(0, 0, 0)
  assert.equal((await frames()).asks, true)
  world.scene.remove(sheet)
  assert.equal((await frames()).asks, false, 'out of the world')
})

test('water seen in a mirror alone moves, while the main view sees that mirror', async (t) => {
  const world = drawingWorld(t)
  lake(world)
  const frames = lived(world)
  const asks = async () => (await frames(2)).asks
  // The lake behind the camera, a wall ahead of it that faces both.
  world.camera.position.set(0, 3, -20)
  world.camera.lookAt(0, 3, -40)
  assert.equal(await asks(), false, 'behind the camera')
  const mirror = object.planarReflection()
  mirror.position.set(0, 0, -30)
  mirror.rotation.x = HALF_PI
  world.scene.add(mirror)
  for (let n = 0; n < 80 && !worldPartsOf(world)!.state.animating; n++) await frames()
  assert.equal(await asks(), true, 'in the mirror')
  mirror.rotation.x = -HALF_PI
  assert.equal(await asks(), false, 'a mirror that turns its back')
  mirror.rotation.x = HALF_PI
  assert.equal(await asks(), true)
  world.camera.lookAt(0, 40, -20.1)
  assert.equal(await asks(), false, 'a mirror out of the main view')
  world.camera.lookAt(0, 3, -40)
  mirror.position.z = 30
  mirror.rotation.x = -HALF_PI
  assert.equal(await asks(), false, 'a mirror behind the camera')
})
