// A slot of the light function atlas drawn while its session streams no texture (the virtual
// textures module off, `texturesStream`) is kept while they stay off — its tiles answered warm, as
// the seat answers while nothing will come —, but drawn only as read at the detail its pages hold:
// once the textures stream again, it is drawn again as soon as its tiles are read at the detail its
// slot shows, where a slot drawn warm while they streamed stays.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { newGraphClocks } from '../../materials/graph/clocks.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { LightFunctionMaps } from '../../lighting/lightFunction/maps.ts'
import { createVirtualTexturesGate } from '../virtualTextures/world/engine.ts'
import { createLightFunctionAtlas } from './atlas.ts'
import type { AtlasShape, LightFunctionPlan } from './plan.ts'

/** One slot of 8 texels, the atlas's whole side. */
const AT: AtlasShape = { edge: 1, slot: 8, side: 8 }

test('a slot drawn while the textures stream nothing is drawn again once they stream and its tiles are read', async () => {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.constant(1, 1, 1))
  const worn = material.lightFunction({ graph })
  const plan = {
    slots: [{ material: worn, cell: 0, x: 0, y: 0 }],
    entryOf: [1],
    table: new Float32Array(AT.side * 4),
    rows: 1,
    skipped: 0,
    version: 0,
  } as LightFunctionPlan
  const { device } = fakeDevice()
  const atlas = createLightFunctionAtlas(device, newGraphClocks())
  const gate = createVirtualTexturesGate()
  const live = { context: { virtualTexturesGate: gate }, run: {} } as unknown as WebgpuPagesRuntime
  // Whether the colour atlas answers the slot's tiles read at its detail (`warm`).
  let warm = true
  const maps: LightFunctionMaps = { slotOf: () => 0, warm: () => warm, entries: () => [] }
  /** One image of the atlas; whether it drew the slot. */
  const drawn = () => {
    const changes = atlas.changes
    atlas.encode(device.createCommandEncoder(), plan, AT, 'colour', maps, live)
    return atlas.changes > changes
  }
  atlas.ask(worn, AT, 'colour')
  await new Promise((landed) => setTimeout(landed, 20))
  gate.drawn = false
  assert.equal(drawn(), true, 'off: drawn from what the pages hold')
  assert.deepEqual([drawn(), atlas.waiting], [false, false], 'off: kept, nothing waited for')
  gate.drawn = true
  warm = false
  assert.deepEqual([drawn(), atlas.waiting], [false, true], 'on: its tiles asked, the image waits')
  warm = true
  assert.equal(drawn(), true, 'its tiles read: drawn again at the detail its slot shows')
  assert.deepEqual([drawn(), atlas.waiting], [false, false], 'drawn warm while streaming: kept')
})
