// The water's sight before its code arrives (`waterSightOf`, `worldParts.ts`): the first frame of a
// world whose water may move asks it, no other world does, and until it lands, or once refused, that
// water moves as one in view; a water nothing moves leaves the world at rest from its first frame.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { families, familyNotices } from '../host/families.ts'
import { onDemand } from '../host/onDemand.ts'
import { drawingWorld, framed, tickingWorld } from './drawingWorld.fixture.ts'
import { worldPartsOf } from './session.ts'
import { aMillisecond, stepUntil } from '../../../../../tests/kit/turns.ts'

const SWELL = { direction: [1, 0] as const, wavelength: 11, amplitude: 0.4, steepness: 0.3 }

/** The sight's family on the engine's loader, its file refused for `t`; how often it was tried. */
function refusedSight(t: TestContext) {
  const real = families.waterSight,
    tried = { count: 0 }
  const refused = async (): ReturnType<typeof real.load> => {
    tried.count++
    throw new Error('offline')
  }
  families.waterSight = onDemand('water sight', refused, (error) => familyNotices.emit(error))
  t.after(() => void (families.waterSight = real))
  return tried
}

/** A world that ticks, a sheet of its water of `waves` in view: whether a frame asks the next. */
async function sheeted(t: TestContext, waves: (typeof SWELL)[]) {
  const world = await tickingWorld(t)
  world.physics.water = { level: 0, waves }
  const sheet = object.mesh(geometry.plane(4, 4), material.meshStandard())
  sheet.waves = world.physics.waterSurface!
  world.scene.add(sheet)
  world.camera.position.set(0, 0, 5)
  const log: number[] = []
  world.onFrame(() => void log.push(world.physics.waterSurface!.time))
  const asks = async () => {
    await framed(world, log)
    return worldPartsOf(world)!.state.animating
  }
  return { world, sheet, asks }
}

test('a flat water rests from its first frame, its sight not there, and never fetches it', async (t) => {
  const tried = refusedSight(t)
  const { world, asks } = await sheeted(t, [])
  assert.equal(await asks(), false, 'the first frame')
  world.thinWater = { thinWaterRipples: true }
  assert.equal(await asks(), false, 'no thin water: ripples move nothing')
  assert.equal(tried.count, 0)
})

test('its sight refused, a water with waves moves on; made flat, it rests', async (t) => {
  const tried = refusedSight(t)
  const { world, sheet, asks } = await sheeted(t, [SWELL])
  assert.equal(await asks(), true)
  // Its tries and the pauses between them, on a mocked clock.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (let n = 0; n < 200 && !families.waterSight.refused(); n++) {
    t.mock.timers.tick(1000)
    await new Promise(setImmediate)
  }
  t.mock.timers.reset()
  assert.ok(families.waterSight.refused() && tried.count > 0, 'refused')
  for (let n = 0; n < 3; n++) {
    const from = sheet.waves!._drawnTime
    assert.equal(await asks(), true, 'the next frame asked')
    assert.ok(sheet.waves!._drawnTime > from, 'the waves drawn moved')
  }
  world.physics.water = { level: 0, waves: [] }
  assert.equal(await asks(), false, 'flat')
})

/** A thin water's material. */
function thinWaterOf() {
  const graph = material.graph('surface')
  graph.output('scatteringCoefficients', graph.constant(0.01, 0.02, 0.03))
  return material.meshPhysical({ graph, transparent: true })
}

test('its sight refused, waves that move no drawn surface leave the world at rest', async (t) => {
  const tried = refusedSight(t)
  const { world, sheet, asks } = await sheeted(t, [SWELL])
  sheet.material = thinWaterOf()
  world.thinWater = { thinWater: false }
  assert.equal(await asks(), false, 'a thin water, its setting off')
  world.thinWater = { thinWater: true }
  world.modules.set('water', false)
  assert.equal(await asks(), false, 'its module off')
  world.modules.set('water', true)
  // Waves the bodies float on, no mesh carried by them.
  sheet.waves = undefined
  assert.equal(await asks(), false, 'no sheet on the waves')
  sheet._link!.flatWater!.hold(sheet)
  assert.equal(await asks(), false, 'a thin water beside them, its ripples still')
  assert.equal(tried.count, 0)
  sheet.waves = world.physics.waterSurface!
  assert.equal(await asks(), true, 'carried again')
})

test('its sight refused, a thin flat water moves by its ripples alone', async (t) => {
  refusedSight(t)
  const { world, sheet, asks } = await sheeted(t, [])
  sheet.material = thinWaterOf()
  assert.equal(await asks(), false, 'no ripples')
  world.thinWater = { thinWaterRipples: true }
  assert.equal(await asks(), true, 'rippling')
  world.thinWater = { thinWaterRipplesSpeed: 0 }
  assert.equal(await asks(), false, 'its ripples still')
  world.thinWater = { thinWaterRipplesSpeed: 1, thinWater: false }
  assert.equal(await asks(), false, 'its setting off')
})

test('water moves from its first frame, its sight not there yet, which a world of none never asks', async (t) => {
  const world = await tickingWorld(t)
  const log: number[] = []
  world.onFrame(() => void log.push(world.physics.waterSurface?._drawnTime ?? Number.NaN))
  const asks = async () => {
    await framed(world, log)
    return worldPartsOf(world)!.state.animating
  }
  const { waterSight } = families,
    asked = () => waterSight.arrived || waterSight.downloading()
  const sheet = object.mesh(geometry.plane(4, 4), material.meshStandard())
  sheet.castShadow = false
  sheet.position.z = 60
  world.scene.add(sheet)
  world.camera.position.set(0, 0, 5)
  await asks()
  assert.equal(asked(), false, 'no water: nothing fetched')
  world.physics.water = { level: 0, waves: [SWELL] }
  sheet.waves = world.physics.waterSurface!
  // The frame asks the sight as it runs: its code is not there, whatever the import takes.
  const get = t.mock.method(waterSight, 'get', () => undefined)
  assert.equal(await asks(), true, 'the next frame asked')
  assert.ok(get.mock.callCount() > 0, 'the sight asked')
  await asks()
  assert.equal(sheet.waves._drawnTime, sheet.waves.time, 'drawn at its time')
  assert.ok(sheet.waves.time > 0)
  get.mock.restore()
  await waterSight.load()
  assert.equal(await asks(), false, 'out of view, once the sight reads it')
})

test('a still view of a world without water is not drawn again', async (t) => {
  const world = drawingWorld(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  const log: number[] = []
  world.onFrame(() => void log.push(world.physics.waterSurface?.time ?? Number.NaN))
  // Its first frame waits for files read from the disk: by the clock, which a count of turns outruns.
  world.render()
  await stepUntil(() => log.length, 5000, aMillisecond)
  for (let n = 0; n < 3; n++) await framed(world, log)
  assert.deepEqual([worldPartsOf(world)!.state.animating, log.at(-1)], [false, Number.NaN])
})

// Last: it loads the sight for good.
for (const loaded of [false, true])
  test(`a sheet of two surfaces moves by the one drawn, its sight ${loaded ? 'loaded' : 'refused'}`, async (t) => {
    if (loaded) await families.waterSight.load()
    else refusedSight(t)
    const { world, sheet, asks } = await sheeted(t, [SWELL])
    sheet.castShadow = false
    sheet.material = [thinWaterOf(), material.meshStandard()] as never
    world.thinWater = { thinWater: false }
    assert.equal(await asks(), true, 'the other than thin water')
    sheet.material = [thinWaterOf(), thinWaterOf()] as never
    assert.equal(await asks(), false, 'thin water alone')
  })
