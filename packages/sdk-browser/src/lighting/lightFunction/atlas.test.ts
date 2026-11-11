// The light function atlas on the tests' device: a slot whose graph reads the time leaves the image
// waiting, drawn again, but while a reference stands the world's clock (`clockStands`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { createLightFunctionAtlas } from './atlas.ts'
import type { LightFunctionMaps } from './maps.ts'
import type { AtlasShape, LightFunctionPlan } from './plan.ts'

/** One slot of 8 texels, the atlas's whole side. */
const AT: AtlasShape = { edge: 1, slot: 8, side: 8 }
/** A colour atlas that holds every texture, read at every detail. */
const MAPS: LightFunctionMaps = { slotOf: () => 0, warm: () => true, entries: () => [] }
/** The compiles of the pipelines asked land. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a slot whose graph reads the time keeps the image waiting, but while a reference stands the world’s clock', async () => {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.multiply(graph.constant(1, 1, 1), graph.time()))
  const pulse = material.lightFunction({ graph })
  const plan = {
    slots: [{ material: pulse, x: 0, y: 0 }],
    entryOf: [1],
    table: new Float32Array(AT.side * 4),
    rows: 1,
    skipped: 0,
  } as LightFunctionPlan
  const { device } = fakeDevice()
  const atlas = createLightFunctionAtlas(device, { time: 0, realTime: 0 })
  const rt = { run: {} }
  const encode = () => atlas.encode(device.createCommandEncoder(), plan, AT, 'colour', MAPS, rt)
  atlas.ask(pulse, AT, 'colour')
  await landed()
  const changes = atlas.changes
  encode()
  assert.ok(atlas.changes > changes, 'the slot is drawn')
  assert.equal(atlas.waiting, true, 'the time moves its image')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  encode()
  assert.equal(atlas.waiting, false, 'the world’s clock stands: nothing waits')
})
