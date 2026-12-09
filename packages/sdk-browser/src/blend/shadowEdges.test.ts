// The blends' trace answers a window from the shadow pool's edge bounds where the device grants their fragment stage a
// storage buffer past those their pipelines bind (`groupLayouts.ts`): the layouts hold the bounds then,
// the groups bind them, the programs declare them and take the edge test (`pagedShadowFragmentTraceWgsl`); elsewhere none of it,
// every tap read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stageBindingCounts } from '../../../../tests/kit/fakeDevice/limitRules.ts'
import { BLEND_SHADOW_EDGES_BINDING } from '../gpu/bind/bindLayout.ts'
import { blendBindEntries } from '../gpu/bind/blendBindEntries.ts'
import { blendLayoutsFor, holdsShadowEdges } from './groupLayouts.ts'
import { blendShader } from './shader.ts'
import { reflectedGroups } from './stagePipelines.ts'
import { waterTableLayout } from '../modules/water/engine.ts'
import { waterGroupLayout } from '../modules/water/kit.fixture.ts'
import { emptyLayout } from './transmission/distortionGroups.ts'
import { oitLayouts } from './oit/oitDevice.ts'
import { layoutEntriesOf } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'

/** A device granting `storage` storage buffers a shader stage. */
const deviceOf = (storage: number) =>
  fakeDevice({ limits: { maxStorageBuffersPerShaderStage: storage } }).device as GPUDevice
/** The edge bounds' entry of `layout`, if it holds one. */
const edgesOf = (layout: GPUBindGroupLayout) =>
  layoutEntriesOf(layout).find((entry) => entry.binding === BLEND_SHADOW_EDGES_BINDING)

test('the layouts hold the edge bounds where the device grants a storage buffer past those the pipelines bind', () => {
  const grantedTo = (n: number) =>
    [false, true].map((sorts) => holdsShadowEdges(blendLayoutsFor(deviceOf(n), false, sorts).full))
  assert.deepEqual([8, 9, 10, 11].map(grantedTo), [
    [false, false],
    [true, false],
    [true, false],
    [true, true],
  ])
  const small = blendLayoutsFor(deviceOf(8), false),
    large = blendLayoutsFor(deviceOf(9), false)
  assert.equal(edgesOf(small.full), undefined)
  assert.equal(holdsShadowEdges(small.full), false)
  for (const layout of [large.full, large.filtered]) {
    assert.deepEqual(edgesOf(layout)?.buffer, { type: 'read-only-storage' })
    assert.equal(edgesOf(layout)?.visibility, GPUShaderStage.FRAGMENT)
    assert.equal(holdsShadowEdges(layout), true)
  }
  const sorting = blendLayoutsFor(deviceOf(10), false, true).full
  assert.equal(holdsShadowEdges(sorting), false, 'programs that sort their layers bind two more')
  const binds = (edges: boolean) =>
    blendBindEntries({} as never, false, undefined, edges).map((entry) => entry.binding)
  assert.ok(binds(true).includes(BLEND_SHADOW_EDGES_BINDING), 'the group binds them')
  assert.ok(!binds(false).includes(BLEND_SHADOW_EDGES_BINDING))
})

test('a traced program declares the bounds and takes the edge test where its layout holds them, every tap elsewhere', () => {
  const shadow = { quality: 1, localShadows: false },
    edges = BLEND_SHADOW_EDGES_BINDING
  const edged = blendShader({}, { translucentShadow: { ...shadow, edges } })
  const taps = blendShader({}, { translucentShadow: shadow })
  const declared = `@group(0) @binding(${BLEND_SHADOW_EDGES_BINDING}) var<storage,read> pagedShadowEdgeBounds:array<u32>;`
  assert.ok(edged.includes(declared), 'the bounds declared')
  assert.ok(
    edged.includes('let edge=pagedShadowPcfEdge(ray,h,point,slope,position,size,halfClimb,umbra);'),
  )
  assert.ok(!taps.includes('pagedShadowEdgeBounds'))
  assert.ok(taps.includes('let edge=PAGED_SHADOW_PCF_TAPS;'))
  // The classic filter reads no bound, whatever the layout holds.
  const classic = blendShader({}, { translucentShadow: { ...shadow, classic: true, edges } })
  assert.ok(!classic.includes('pagedShadowEdgeBounds'))
})

/** The storage buffers the fragment stage of a pipeline over `groups` binds. */
const fragmentStorage = (groups: GPUBindGroupLayout[]) =>
  stageBindingCounts({ bindGroupLayouts: groups })
    .filter(({ kind }) => kind === 'storage buffers in the Fragment')
    .reduce((most, { count }) => Math.max(most, count), 0)

test('every pipeline drawn over a layout holding the bounds fits the device that grants them: an exclusion volume’s table, the sorted layers’ collect', () => {
  let granted = 0
  for (const storage of [8, 9, 10, 11])
    for (const sorts of [false, true]) {
      const device = deviceOf(storage)
      const { full } = blendLayoutsFor(device, false, sorts)
      if (!holdsShadowEdges(full)) continue
      granted++
      // The groups past the blend's of the pipelines that bind the most storage buffers in their fragment stage: the
      // water's and the front's cut stage in a world that holds an exclusion volume (`waterPipelines.ts`, `frontStage.ts`:
      // its table a texture, no storage buffer past the blend's), the sorted layers' collect (`oitPipelines.ts`).
      const after = [
        [...reflectedGroups(device), waterGroupLayout(device, 'shade', true)],
        [...reflectedGroups(device), waterGroupLayout(device, 'composite')],
        [emptyLayout(device), waterTableLayout(device)],
        ...(sorts ? [[...reflectedGroups(device), oitLayouts(device).collect]] : []),
      ]
      for (const groups of after) {
        const bound = fragmentStorage([full, ...groups])
        assert.ok(bound <= storage, `${bound} storage buffers of ${storage}, sorted ${sorts}`)
      }
    }
  assert.equal(granted, 4, 'nine storage buffers without sorting, eleven with')
})
