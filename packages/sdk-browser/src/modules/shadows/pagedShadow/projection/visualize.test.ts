// The paged shadow map views' projection: the two kernels assemble, keep the page their last ray read, draw each mode as its reference does,
// and leave the projection's own programs as they were.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { assertProgramAssembles } from '../../../../gpu/core/wgslNames.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { cachedPageLegend, viewTitle } from '../debug/visualizeView.ts'
import { pagedShadowLocalsProjectionWgsl, pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'
import { visualizedLight, pagedShadowVisualizeRequest } from './visualizePass.ts'
import {
  pagedShadowIntToColor,
  pagedShadowVirtualPageColor,
} from '../../../../lighting/shadows/pagedShadow/debug/pageColorWgsl.ts'
import {
  modeConstant,
  PAGED_SHADOW_VISUALIZE_OUTPUT_WGSL,
  PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL,
  pagedShadowVisualizeLocalsWgsl,
  pagedShadowVisualizePerLightWgsl,
  pagedShadowVisualizeSunsWgsl,
} from './visualizeWgsl.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const SUNS = pagedShadowVisualizeSunsWgsl(LAYOUT)
const LOCALS = pagedShadowVisualizeLocalsWgsl(LAYOUT)
const PER_LIGHT = pagedShadowVisualizePerLightWgsl(LAYOUT)

test('the views’ kernels are programs a device takes, and name no word of the engine’s rules out', () => {
  assertProgramAssembles(SUNS, 'pagedShadowVisualizeSuns', 'the suns’ kernel')
  assertProgramAssembles(LOCALS, 'pagedShadowVisualizeLocals', 'the local lights’ kernel')
  assertProgramAssembles(PER_LIGHT, 'pagedShadowVisualizeLocals', 'the per-light kernel')
  // What these files write: no backtick in the text, none of the reference’s names.
  for (const code of [
    PAGED_SHADOW_VISUALIZE_OUTPUT_WGSL.text,
    PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL.text,
    pagedShadowIntToColor.text,
    pagedShadowVirtualPageColor.text,
  ]) {
    assert.doesNotMatch(code, /`/)
    assert.doesNotMatch(code, /unreal|epic|lumen|nanite|substrate|megalights/i)
  }
})

test('the suns’ kernel adds the suns in the order of their records, and the locals’ adds the lights of the pixel’s cell to that sum', () => {
  const suns = functionsOf(SUNS, ['pagedShadowVisualizeSuns'])
  assert.match(suns, /for\(var k=0u;k<pagedShadowView\.sunCount;k\+\+\)\{/)
  assert.match(suns, /pagedShadowSeen\.map=NO_INDEX;/)
  assert.match(suns, /colour=pagedShadowVisualizeOutput\(k,r,colour,true\);/)
  assert.equal(suns.match(/textureStore\(/g)?.length, 1)
  const locals = functionsOf(LOCALS, ['pagedShadowVisualizeLocals'])
  assert.match(locals, /colour=textureLoad\(pagedShadowVizIn,pixel\.pos,0\);/)
  assert.match(locals, /list=pagedMapShadowedList\(pixelCell\(/)
  assert.match(locals, /if\(listed\)\{colour=pagedShadowVisualizeOutput\(k,r,colour,false\);\}/)
  // A group with no light to walk keeps the suns’ colour.
  assert.equal(locals.match(/textureStore\(pagedShadowVizOut,pixel\.pos,colour\);/g)?.length, 2)
  // The tables of the stage: the page records join, the counters and the lights’ tile lists go.
  assert.match(SUNS, /pagedShadowPoolPageInfo/)
  assert.doesNotMatch(SUNS + LOCALS, /pagedShadowStats|tileLights/)
})

test('the per-light kernel adds every local light of the frame to the suns’ sum, with no light grid', () => {
  const each = functionsOf(PER_LIGHT, ['pagedShadowVisualizeLocals'])
  assert.match(each, /colour=textureLoad\(pagedShadowVizIn,pixel\.pos,0\);/)
  assert.match(each, /for\(var k=pagedShadowView\.sunCount;k<pagedShadowView\.lightCount;k\+\+\)\{/)
  assert.match(each, /pagedShadowLightParticipates\(k,pixel\.info,pixel\.shifted\)/)
  assert.match(each, /colour=pagedShadowVisualizeOutput\(k,r,colour,false\);/)
  assert.doesNotMatch(PER_LIGHT, /pagedShadowLightGrid|directLights|pagedMapShadowedList/)
})

test('each mode id is one bit, and a constant of the output function', () => {
  const ids = Object.values(PAGED_SHADOW_MAP_VIEWS)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ids) assert.equal(id & (id - 1), 0)
  for (const [view, id] of Object.entries(PAGED_SHADOW_MAP_VIEWS))
    assert.match(SUNS, new RegExp(`const ${modeConstant(view)}:u32=${id}u;`))
})

test('the output function draws each mode with the reference’s weights', () => {
  const out = functionsOf(SUNS, ['pagedShadowVisualizeOutput'])
  // One light shown alone and in full, else a quarter of each light added.
  assert.match(out, /if\(one&&u32\(pagedShadowViz\.light\)!=k\)\{return accumulator;\}/)
  assert.match(out, /if\(r\.rayCount==0u\)\{return accumulator;\}/)
  assert.match(
    out,
    /output=mix\(vec4f\(0\.0,0\.0,0\.5,1\.0\),vec4f\(1\.0,1\.0,0\.0,1\.0\),r\.shadowFactor\);/,
  )
  assert.match(out, /output\.b=min\(output\.b,0\.12\);/)
  assert.match(out, /0\.8\*pagedShadowIntToColor\(level\)\+0\.2\*shadow/)
  assert.match(out, /0\.4\*pageColor\+0\.4\*pagedShadowIntToColor\(level\)\+0\.2\*shadow/)
  assert.match(out, /accumulator\.xy\+vec2f\(f32\(r\.rayCount\),f32\(rayMost\)\)/)
  assert.match(out, /select\(0\.25,0\.9,one\)/)
  assert.match(out, /output=vec4f\(rgb\+accumulator\.rgb,0\.9\);/)
  assert.match(out, /mix\(color,dirtyColor,0\.8\)/)
  assert.match(out, /0\.55\*cacheColor\+0\.25\*pagedShadowGrayscale\(pageColor\)\+0\.2\*shadow/)
  // The distance to the occluder, 2000 cm to white, in the metres of the trace.
  assert.match(out, /r\.occluderDistance\/20\.0+/)
  // A mode that draws nothing leaves the pixel as it was.
  assert.match(out, /if\(output\.a>0\.0\)\{return output;\}\n return accumulator;/)
})

test('the page state words are the pool’s own for the reference’s', () => {
  const out = functionsOf(SUNS, ['pagedShadowVisualizeOutput'])
  assert.match(out, /pageFlags&PAGED_SHADOW_PAGE_DYNAMIC_STALE/)
  assert.match(out, /pageFlags&PAGED_SHADOW_PAGE_STATIC_STALE/)
  assert.match(out, /pageFlags&PAGED_SHADOW_META_FORCE_CACHED/)
  assert.match(out, /pageFlags&PAGED_SHADOW_META_STATIC_DRAWN/)
  assert.match(out, /pageFlags&PAGED_SHADOW_META_DYNAMIC_DRAWN/)
  assert.match(out, /pageFlags&PAGED_SHADOW_META_STATIC_STALE/)
  assert.match(out, /pageFlags&PAGED_SHADOW_META_DYNAMIC_STALE/)
})

test('the trace keeps its last ray’s page only for the views; the projection’s own programs are as they were', () => {
  const trace = functionsOf(SUNS, ['pagedShadowRayTexel', 'pagedShadowRayBegin'])
  assert.match(
    trace,
    /pagedShadowSeen=PagedShadowSeen\(t\.levelHandle\.id,u32\(pagedShadowProjectionData\[t\.levelHandle\.id\]\.mapLevel\),t\.mapTexelXY,t\.poolTexel\);/,
  )
  assert.match(trace, /pagedShadowSeen=PagedShadowSeen\(h\.id,mip,page\.mapTexelXY,page\.poolTexel\);/)
  assert.match(trace, /pagedShadowSeen\.map=NO_INDEX;/)
  for (const code of [pagedShadowSunsProjectionWgsl(LAYOUT), pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint')]) {
    assert.doesNotMatch(code, /pagedShadowSeen|PagedShadowSeen|pagedShadowViz/)
    assert.match(code, /return pagedShadowClipmapTexel\(h,\(\*ray\)\.pages\.page,uv\);/)
  }
})

test('the request: a view’s mode id with the settings that shape it, none for another mode', () => {
  const settings = {
    shadowVisualizeLightName: '',
    shadowVisualizeCachedPagesOnly: false,
    shadowVisualizeOverdrawScale: 15,
  }
  const lights = [{ id: 'sun' }, { id: 'lamp.left' }, { id: 'lamp.right' }]
  assert.deepEqual(pagedShadowVisualizeRequest('paged-shadow-map-cached-page', settings, lights), {
    mode: 8,
    light: -1,
    cachedOnly: false,
    overdrawScale: 15,
  })
  assert.deepEqual(
    pagedShadowVisualizeRequest(
      'paged-shadow-map-overdraw',
      { ...settings, shadowVisualizeOverdrawScale: 40 },
      lights,
    ),
    { mode: 1024, light: -1, cachedOnly: false, overdrawScale: 40 },
  )
  assert.deepEqual(
    pagedShadowVisualizeRequest(
      'paged-shadow-map-ray-count',
      { ...settings, shadowVisualizeLightName: 'lamp.right' },
      lights,
    ),
    { mode: 16, light: 2, cachedOnly: false, overdrawScale: 15 },
  )
  assert.equal(
    pagedShadowVisualizeRequest('paged-shadow-map-clipmap-virtual-space', settings, lights),
    undefined,
  )
  assert.equal(pagedShadowVisualizeRequest('shadows', settings, lights), undefined)
  assert.equal(pagedShadowVisualizeRequest(undefined, settings, lights), undefined)
})

test('the light name: exact before partial, the first of its kind, every light for none or a stranger', () => {
  const lights = [{ id: 'lamp.left' }, { id: 'lamp' }, { id: 'lamp.right' }]
  assert.equal(visualizedLight(lights, ''), -1)
  assert.equal(visualizedLight(lights, 'lamp'), 1)
  assert.equal(visualizedLight(lights, 'right'), 2)
  assert.equal(visualizedLight(lights, 'lamp.'), 0)
  assert.equal(visualizedLight(lights, 'moon'), -1)
})

test('the legends: the views’ titles, and the cached-page entries by light and by the kept-pages setting', () => {
  assert.equal(viewTitle('paged-shadow-map-gpu-invalidated-page'), 'Gpu Invalidated Page')
  const labels = (one: boolean, only: boolean) =>
    cachedPageLegend(one, only).map(([label]) => label)
  assert.deepEqual(labels(false, false), ['All Invalidated', 'Dynamic Invalidated', 'Force cached'])
  assert.deepEqual(labels(true, false), [
    'Cached',
    'All Invalidated',
    'Dynamic Invalidated',
    'Force cached',
  ])
  assert.deepEqual(labels(false, true), ['Cached'])
})
