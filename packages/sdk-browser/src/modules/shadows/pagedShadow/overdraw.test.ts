// The overdraw view's slice of the pool: made only with a layout that asks it, counted into by the hardware fragment and the software raster, read by the views' kernels, cleared with the frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_MAP_VIEWS } from '../../../../../sdk-core/src/diagnostic/views.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { device } from './prefilteredBuffers.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_POOL_SLICES } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  pagedShadowResourceBytes,
  poolSliceBytes,
} from '../../../lighting/shadows/pagedShadow/layoutBytes.ts'
import {
  createPagedShadowResources,
  pagedShadowBindGroupEntries,
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  pagedShadowRenderCountWgsl,
  pagedShadowRenderFragmentSpecs,
  pagedShadowRenderRasterWgsl,
} from './render/renderRasterWgsl.ts'
import { pagedShadowRenderVoxelWgsl } from './render/renderVoxelWgsl.ts'
import {
  pagedShadowRenderSoftwareWgsl,
  pagedShadowSoftwareSpecs,
} from './render/renderSoftwareWgsl.ts'
import { pagedShadowSoftwareOverdraw } from '../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { pagedShadowProjectionRegionWgsl } from './projection/projectionRegionWgsl.ts'
import {
  PAGED_SHADOW_VISUALIZE_OVERDRAW_OUTPUT_WGSL,
  pagedShadowVisualizeLocalsWgsl,
  pagedShadowVisualizePerLightWgsl,
  pagedShadowVisualizeSpecs,
  pagedShadowVisualizeSunsWgsl,
} from './projection/visualizeWgsl.ts'

const MAPS = { coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 } as const
const OFF = pagedShadowLayout(MAPS)
const ON = pagedShadowLayout({ ...MAPS, overdraw: true })

test('the view is a mode of the views, a bit of its own', () => {
  const ids = Object.values(PAGED_SHADOW_MAP_VIEWS)
  assert.equal(PAGED_SHADOW_MAP_VIEWS['paged-shadow-map-overdraw'], 1024)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every((id) => (id & (id - 1)) === 0))
})

test('only a layout that asks it makes the slice, a pool slice of the same bytes after the two', () => {
  assert.equal(OFF.overdraw, false)
  assert.equal(ON.overdraw, true)
  const plain = device()
  assert.equal(
    createPagedShadowResources(plain.device, MAPS).pagePool.length,
    PAGED_SHADOW_POOL_SLICES,
  )
  const fake = device()
  const res = createPagedShadowResources(fake.device, { ...MAPS, overdraw: true })
  assert.equal(res.pagePool.length, PAGED_SHADOW_POOL_SLICES + 1)
  assert.equal(res.pagePool[PAGED_SHADOW_POOL_SLICES]!.size, poolSliceBytes(ON))
  assert.equal(pagedShadowResourceBytes(ON) - pagedShadowResourceBytes(OFF), poolSliceBytes(ON))
})

test('the slice is bound by its own spec and counted or read by name', () => {
  const counting: PagedShadowBindingSpec = {
    resource: 'overdrawSlice',
    binding: 7,
    access: 'atomic',
  }
  const reading: PagedShadowBindingSpec = { resource: 'overdrawSlice', binding: 6 }
  const add = wgslSource(pagedShadowBindingsWgsl(1, [counting], ON))
  assert.match(
    add,
    /@group\(1\) @binding\(7\) var<storage,read_write> pagedShadowOverdraw:array<atomic<u32>>;/,
  )
  assert.match(
    add,
    /fn pagedShadowOverdrawAdd\(t:vec2u\)\{atomicAdd\(&pagedShadowOverdraw\[pagedShadowOverdrawTexelIndex\(t\)\],1u\);\}/,
  )
  const load = wgslSource(pagedShadowBindingsWgsl(1, [reading], ON))
  assert.match(load, /@binding\(6\) var<storage,read> pagedShadowOverdraw:array<u32>;/)
  assert.match(load, /fn pagedShadowOverdrawLoad\(t:vec2u\)->u32/)
  const res = createPagedShadowResources(device().device, { ...MAPS, overdraw: true })
  assert.deepEqual(pagedShadowBindGroupEntries(res, [counting]), [
    { binding: 7, resource: { buffer: res.pagePool[PAGED_SHADOW_POOL_SLICES] } },
  ])
})

test('the hardware fragment counts after the page test and before the depth, in the casters’ and the voxels’ tiers', () => {
  assert.equal(
    pagedShadowRenderFragmentSpecs(OFF).some((s) => s.resource === 'overdrawSlice'),
    false,
  )
  assert.equal(pagedShadowRenderFragmentSpecs(ON).at(-1)?.resource, 'overdrawSlice')
  assert.match(pagedShadowRenderCountWgsl(ON).text, /pagedShadowOverdrawAdd\(texel\)/)
  assert.doesNotMatch(pagedShadowRenderCountWgsl(OFF).text, /pagedShadowOverdrawAdd/)
  for (const make of [pagedShadowRenderRasterWgsl, pagedShadowRenderVoxelWgsl]) {
    const code = make(ON)
    assertProgramAssembles(code, 'pagedShadowRenderFs', 'the fragment with the slice')
    assert.match(code, /var<storage,read_write> pagedShadowOverdraw:/)
    assert.match(code, /discard;\}\n pagedShadowRenderCount\(texel\);\n/)
    const plain = make(OFF)
    assertProgramAssembles(plain, 'pagedShadowRenderFs', 'the fragment without it')
    assert.doesNotMatch(plain, /pagedShadowOverdraw[A-Z]?[a-z]*:|atomicAdd/)
  }
})

test('the software raster counts every covered pixel of a drawn page before its tests, where the stage has the buffer', () => {
  const code = pagedShadowRenderSoftwareWgsl(ON, undefined, undefined, false, false, false, true)
  assertProgramAssembles(code, 'pagedShadowRenderSoftware', 'with the slice')
  assert.match(code, /pagedShadowOverdrawAdd\(texel\);\n let slice=0u;/)
  assert.equal(pagedShadowSoftwareSpecs(false, false, true).at(-1)?.resource, 'overdrawSlice')
  assert.equal(pagedShadowSoftwareSpecs(true, true, true).at(-1)?.binding, 7)
  assert.doesNotMatch(pagedShadowRenderSoftwareWgsl(OFF), /pagedShadowOverdraw/)
  // The eight storage buffers every device has, one more for the second pool slice, one for the projection data, one for the slice.
  const limits = (maxStorageBuffersPerShaderStage: number) =>
    ({ limits: { maxStorageBuffersPerShaderStage } }) as unknown as Pick<GPUDevice, 'limits'>
  assert.deepEqual(
    [8, 9, 10, 11, 12].map((n) => pagedShadowSoftwareOverdraw(limits(n), true)),
    [false, false, false, true, true],
  )
  assert.equal(pagedShadowSoftwareOverdraw(limits(16), false), false)
})

test('the views read the slice in the place of the page records, with no back-face cull', () => {
  assert.equal(pagedShadowVisualizeSpecs(OFF).at(-1)?.resource, 'poolPageInfo')
  assert.deepEqual(pagedShadowVisualizeSpecs(ON).at(-1), { resource: 'overdrawSlice', binding: 6 })
  assert.equal(pagedShadowVisualizeSpecs(ON).length, pagedShadowVisualizeSpecs(OFF).length)
  assert.doesNotMatch(pagedShadowProjectionRegionWgsl('gbuffer', false), /cullBackfacing/)
  assert.match(pagedShadowProjectionRegionWgsl('gbuffer'), /cullBackfacing/)
  const output = PAGED_SHADOW_VISUALIZE_OVERDRAW_OUTPUT_WGSL.text
  assert.doesNotMatch(output, /`/)
  assert.match(output, /count=pagedShadowOverdrawLoad\(seen\.poolTexel\)/)
  assert.match(output, /select\(accumulator\.x,0\.0,one\)/)
  assertProgramAssembles(pagedShadowVisualizeSunsWgsl(ON), 'pagedShadowVisualizeSuns', 'the suns')
  assertProgramAssembles(
    pagedShadowVisualizeLocalsWgsl(ON),
    'pagedShadowVisualizeLocals',
    'the locals',
  )
  assertProgramAssembles(
    pagedShadowVisualizePerLightWgsl(ON),
    'pagedShadowVisualizeLocals',
    'the per-light',
  )
  assert.doesNotMatch(pagedShadowVisualizeSunsWgsl(ON), /pagedShadowPoolPageInfo/)
})
