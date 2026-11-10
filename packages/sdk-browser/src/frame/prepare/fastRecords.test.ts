// The records a frame reads by name keep V8's fast properties: a struct's words (`fieldLayout`), a
// session's layout and its cluster state, a surface's record, a readback ring, the card raster, the
// particles' scene depth and a guide packing's vertex pair. Each was a dictionary — members given
// one by one past a few, an accessor in a literal —, every read of it a lookup by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dictionaries, saturateEmptyShape } from '../../../../math/src/fastProperties.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { viewWord } from '../../geometry/dag/viewLayout.ts'
import { TAA_VIEW } from '../../post/taa/bindingsWgsl.ts'
import { LIGHTING_PARAMS } from '../../lighting/surfaceCache/lighting/layout.ts'
import { declareSurface, redeclareSurface } from '../../geometry/pages/surfaceRecord.ts'
import { createReadbackRing } from '../../gpu/core/readbackRing.ts'
import { fieldSettingsOf } from '../../lighting/surfaceCache/frame.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { settingsRecord, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createCardRaster } from '../../lighting/surfaceCache/capture/cardRaster.ts'
import { sceneDepth } from '../../particles/gpu/stepPlan.ts'
import { createVertexPair } from '../../guides/vertexPair.ts'
import { createGuidePacking } from '../../guides/guidePack.ts'
import { world } from './sharedPages.fixture.ts'
import '../../wasm/sdkWasm.fixture.ts'

installGpuGlobals()
saturateEmptyShape()

test('a struct’s words are one record made whole, each word where the struct lays it', () => {
  const fields = Array.from({ length: 40 }, (_, k) => [`f${k}`, k % 3 ? 'u32' : 'vec4f'] as const)
  const made = fieldLayout('Made', fields)
  assert.deepEqual(
    dictionaries({ made: made.at, taa: TAA_VIEW.at, lighting: LIGHTING_PARAMS.at }),
    [],
  )
  assert.equal(made.at.f0, 0)
  assert.equal(made.at.f1, 4, 'after a vec4f')
  assert.equal(made.at.f3, 8, 'a vec4f aligned to four words')
  assert.equal(typeof viewWord('occlusion'), 'number')
})

test('the global distance field’s settings an image asks five times are read once a write', () => {
  let reads = 0
  const context = trackSettings(
    new Proxy({}, { get: (target, key) => (reads++, Reflect.get(target, key)) }),
  )
  const state = { field: settingsRecord(GLOBAL_DISTANCE_FIELD_RULES) }
  const read = () => fieldSettingsOf({ context } as never, state as never)
  assert.equal(read(), state.field)
  const first = reads
  for (let k = 0; k < 4; k++) read()
  assert.equal(reads, first, 'no other reading of the context')
  assert.deepEqual(dictionaries({ field: state.field }), [])
})

test('a session’s layout and its cluster state, with the journal’s and the flags’ readers, keep fast properties', async () => {
  const gpu = fakeDevice()
  for (let made = 0; made < 2; made++) {
    const opened = await world(gpu, declareSurface({ family: 'standard' }))
    const { layout } = opened.rt
    const { clusters } = layout
    assert.deepEqual(
      dictionaries({
        layout,
        clusters,
        residencyChanges: clusters.residencyChanges,
        touched: clusters.touched,
        residency: clusters.residency,
      }),
      [],
    )
    assert.equal(clusters.residency.length, layout.packedPages.length, 'read live')
    const touched = clusters.touched.count
    clusters.touchPage(layout.packedPages.length + 7)
    assert.equal(clusters.touched.count, touched + 1, 'the journal’s count read live')
    await opened.close()
  }
})

test('a surface’s record keeps fast properties, declared and declared again', () => {
  const surface = declareSurface({ family: 'standard', roughness: 0.4 })
  const other = declareSurface({ family: 'basic' })
  assert.deepEqual(dictionaries({ surface, other }), [])
  assert.equal(surface.version, 0)
  assert.equal(surface.roughness, 0.4)
  redeclareSurface(surface, { family: 'standard', roughness: 0.7, transparent: true })
  assert.deepEqual(dictionaries({ surface }), [])
  assert.equal(surface.roughness, 0.7)
  assert.equal(surface.transparent, true)
  assert.equal(surface.version, 1, 'the write journaled')
})

test('a readback ring keeps fast properties, its bytes those of the buffers it holds', async () => {
  const { device } = fakeDevice()
  const ring = createReadbackRing(device, { label: 'r', bytes: 16, count: 1 }, () => {})
  assert.deepEqual(dictionaries({ ring }), [])
  assert.equal(ring.bytes, 0, 'none made yet')
  ring.take()
  ring.submitted()
  assert.equal(ring.bytes, 16)
  await new Promise((settle) => setImmediate(settle))
  ring.take(0, 64)
  assert.equal(ring.bytes, 64, 'the free one too small, made again at the size asked')
  ring.destroy()
  assert.equal(ring.bytes, 0)
})

test('the card raster, the particles’ scene depth and a guide packing’s vertex pair keep fast properties', async () => {
  const gpu = fakeDevice()
  const { rt } = await world(gpu, declareSurface({ family: 'standard' }))
  const layout = gpu.device.createBindGroupLayout({ entries: [] })
  for (let made = 0; made < 2; made++) {
    const raster = createCardRaster(rt, gpu.device, () => [])
    const depth = sceneDepth(gpu.device, layout)
    const pair = createVertexPair(gpu.device, 'guides')
    assert.deepEqual(dictionaries({ raster, depth, pair }), [], `made ${made}`)
    assert.equal(raster.ready(0), false, 'a placement the cut holds no rank of is not drawn')
    assert.equal(raster.failure, undefined)
    depth.see({ viewProj: [1], eye: [0, 0, 0], time: 0, drawn: [2] })
    assert.deepEqual([depth.viewProj, depth.drawn], [[1], [2]], 'what the image saw, read live')
    assert.equal(pair.instances, undefined, 'none made yet')
    assert.equal(pair.grow({ ...createGuidePacking(), count: 1 }), undefined)
    assert.ok(pair.instances, 'the instances made, read live')
    pair.drop()
    raster.dispose()
  }
})
