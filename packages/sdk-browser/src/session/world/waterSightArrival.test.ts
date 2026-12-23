// The water's sight before its code arrives (`waterSightOf`, `worldParts.ts`): the first frame of a
// world of water asks it, no other world does, and until it lands the water moves as one in view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { families } from '../host/families.ts'
import { drawingWorld, framed, tickingWorld } from './drawingWorld.fixture.ts'
import { worldPartsOf } from './session.ts'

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
  world.physics.water = {
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 11, amplitude: 0.4, steepness: 0.3 }],
  }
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
  for (let n = 0; n < 3; n++) await framed(world, log)
  assert.deepEqual([worldPartsOf(world)!.state.animating, log.at(-1)], [false, Number.NaN])
})
