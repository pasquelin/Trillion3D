// The blends' trace answers a window from the shadow pool's edge bounds where the device grants their fragment stage a
// storage buffer past those their programs bind (`groupLayouts.ts`, `grantsShadowEdges`): the layouts hold the bounds then,
// the groups bind them, the programs declare them and take the edge test (`vsmFragmentTraceWgsl`); elsewhere none of it,
// every tap read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BLEND_SHADOW_EDGES_BINDING } from '../gpu/bind/bindLayout.ts'
import { blendBindEntries } from '../gpu/bind/blendBindEntries.ts'
import { blendLayoutsFor, grantsShadowEdges, holdsShadowEdges } from './groupLayouts.ts'
import { blendShader } from './shader.ts'

/** A device granting `storage` storage buffers a shader stage. */
const deviceOf = (storage: number) =>
  fakeDevice({ limits: { maxStorageBuffersPerShaderStage: storage } }).device as GPUDevice
/** The edge bounds' entry of `layout`, if it holds one. */
const edgesOf = (layout: GPUBindGroupLayout) =>
  [...(layout as unknown as { entries: Iterable<GPUBindGroupLayoutEntry> }).entries].find(
    (entry) => entry.binding === BLEND_SHADOW_EDGES_BINDING,
  )

test('the layouts hold the edge bounds where the device grants a storage buffer past those the programs bind', () => {
  const grantedTo = (n: number) =>
    [false, true].map((sorts) => grantsShadowEdges(deviceOf(n), sorts))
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
  const sorting = blendLayoutsFor(deviceOf(9), false, true).full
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
  const declared = `@group(0) @binding(${BLEND_SHADOW_EDGES_BINDING}) var<storage,read> vsmEdgeBounds:array<u32>;`
  assert.ok(edged.includes(declared), 'the bounds declared')
  assert.ok(edged.includes('let edge=vsmPcfEdge(ray,h,point,slope,position,size,halfClimb,umbra);'))
  assert.ok(!taps.includes('vsmEdgeBounds'))
  assert.ok(taps.includes('let edge=VSM_PCF_TAPS;'))
  // The classic filter reads no bound, whatever the layout holds.
  const classic = blendShader({}, { translucentShadow: { ...shadow, classic: true, edges } })
  assert.ok(!classic.includes('vsmEdgeBounds'))
})
