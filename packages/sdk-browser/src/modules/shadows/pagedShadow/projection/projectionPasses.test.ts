// The projection is two passes: the suns' (every sun a layer of the suns' mask, every lane tracing
// its own ray count) and the local lights' (each pixel walks its cell of the light grid, packs up
// to the configured number of lights in four bits each).
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { pagedShadowLocalsProjectionWgsl, pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'
import { pagedShadowPerLightProjectionWgsl } from './perLightProjectionWgsl.ts'
import { pagedShadowFragmentTraceWgsl } from '../../../../lighting/direct/shadowTraceWgsl.ts'
import {
  PAGED_SHADOW_TRACE_KINDS_BOTH,
  PAGED_SHADOW_TRACE_KINDS_LOCAL,
  PAGED_SHADOW_TRACE_KINDS_SUN,
} from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS,
  PAGED_SHADOW_PROJECTION_VIEW_BYTES,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  writePagedShadowProjectionFrame,
  type PagedShadowProjectionLight,
} from './projectionPass.ts'
import { camera, sun } from './projectionScene.fixture.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  PAGED_SHADOW_PROJECTION_HEADER_WORDS,
  PAGED_SHADOW_PROJECTION_VIEW_WORD,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../../../sdk-core/src/contracts/shadowMapOptions.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const SUNS = pagedShadowSunsProjectionWgsl(LAYOUT)
const LOCALS = pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint')
const LONE = wgslSource(
  pagedShadowFragmentTraceWgsl(0, { view: 0, noise: 1 }, PAGED_SHADOW_TRACE_KINDS_BOTH),
)

test('the suns’ pass stores a layer a sun under the uniform sun count, and its occluder’s distance past them', () => {
  const entry = functionsOf(SUNS, ['pagedShadowProjectSuns'])
  // The share, and the occluder's distance in the layer the uniform's count of suns past it, where the mask holds one.
  assert.equal(entry.match(/textureStore\(/g)?.length, 2)
  assert.match(
    entry,
    /if\(pagedShadowView\.sunCount\+k<textureNumLayers\(pagedShadowSunMask\)\)\{\n {3}textureStore\(pagedShadowSunMask,pixel\.pos,pagedShadowView\.sunCount\+k,vec4f\(select\(-1\.0,r\.occluderDistance,r\.rayCount>0u&&r\.shadowFactor<1\.0\)\)\);/,
  )
  assert.match(entry, /for\(var k=0u;k<pagedShadowView\.sunCount;k\+\+\)\{/)
  // A lane out of the rect stores nothing (every store is under `pixel.inRect`), so it leaves once its pixel is read; a pixel in the rect that no sun shades still stores its 1.
  assert.match(entry, /let pixel=[^\n]*;\n if\(!pixel\.inRect\)\{return;\}/)
  assert.match(entry, /textureStore\(pagedShadowSunMask,pixel\.pos,k,vec4f\(/)
  assert.match(SUNS, /texture_storage_2d_array<r32float,write>/)
  assert.match(SUNS, /lights:array<PagedShadowProjectionLight,1024>/)
  assert.equal(PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS, 1024)
  // The classic shadows' block (twenty vec4s) and the toon profiles' extinctions (a float a profile row, 256 of them) close the view, after the lights; the header and the records lie where they did.
  assert.equal(PAGED_SHADOW_PROJECTION_VIEW_BYTES, 416 + 1024 * 48 + 320 + 1024)
})

test('the local lights’ pass walks its pixel’s shadowed lights and packs four bits a light', () => {
  const entry = functionsOf(LOCALS, ['pagedShadowProjectLocals', 'pagedShadowMaskPack'])
  // The mask is stored once on each path out: a group with no light to walk leaves at once, else after the walk.
  assert.equal(entry.match(/textureStore\(/g)?.length, 2)
  assert.equal(entry.match(/textureStore\(pagedShadowLocalMask,pixel\.pos,mask\);/g)?.length, 2)
  assert.match(entry, /list=pagedMapShadowedList\(pixelCell\(/)
  assert.match(
    entry,
    /if\(list\.y>pagedShadow\.onePassMaxLights\)\{pagedShadowStatsOr\(PAGED_SHADOW_OVERFLOW_FLAGS,/,
  )
  assert.match(entry, /let own=min\(list\.y,pagedShadow\.onePassMaxLights\);/)
  assert.doesNotMatch(LOCALS, /fn pagedShadowPruneLightGrid\(/, 'the marking prunes the grid')
  assert.match(entry, /\(\*mask\)\[lane\/ONE_PASS_MASK_LANES\]\|=/)
  assert.match(LOCALS, /const ONE_PASS_MASK_BITS:u32=4u;/)
  assert.match(LOCALS, /texture_storage_2d<rg32uint,write>/)
  // The mask holds as many words as the number of lights asks.
  assert.deepEqual([1, 8, 9, 16, 17, 32].map(onePassMaskFormat), [
    'r32uint',
    'r32uint',
    'rg32uint',
    'rg32uint',
    'rgba32uint',
    'rgba32uint',
  ])
})

test('the local lights’ pass walks its own list, no vote and no barrier tying its lanes', () => {
  const entry = functionsOf(LOCALS, ['pagedShadowProjectLocals'])
  // A lane with no light stores its zero mask and leaves alone; the light loop runs to its own count.
  assert.equal(entry.match(/return;/g)?.length, 1)
  assert.match(
    entry,
    /if\(own==0u\)\{\n\s*if\(pixel\.inRect\)\{textureStore\(pagedShadowLocalMask,pixel\.pos,mask\);\}\n\s*return;/,
  )
  assert.match(entry, /for\(var lane=0u;lane<own;lane\+\+\)\{/)
  // A pixel past its list traces as a no-op.
  assert.match(
    entry,
    /let inLight=listed&&pagedShadowLightParticipates\(k,pixel\.info,pixel\.shifted\);/,
  )
  assert.match(
    entry,
    /pagedShadowTraceLight\(pagedShadowView\.lights\[k\],pixel,receiver,inLight\)/,
  )
  for (const module of [SUNS, LOCALS, pagedShadowPerLightProjectionWgsl(LAYOUT)])
    assert.doesNotMatch(
      wgslSource(module),
      /pagedShadowVote|Voted|pagedShadowLane|workgroupBarrier|workgroupUniformLoad|subgroup|halfStops|pagedShadowListMost/,
    )
})

test('nine lights: one pagedShadow.projection pass, each light at its offset of the view', async () => {
  const { project, res, computePasses, upload: uploaded, device } = projectionKit()
  const lights: PagedShadowProjectionLight[] = Array.from({ length: 9 }, (_, k) => ({
    type: 'point',
    mapId: 8192 + 6 * k,
    direction: [0, -1, 0],
    position: [k, 2, 3],
    radius: 10,
  }))
  // The first frame asks the pipelines; the pass is counted once they are compiled.
  project(lights)
  await pipelinesSettled(device)
  project(lights)
  assert.deepEqual(
    computePasses.map(({ label }) => label),
    ['pagedShadow.projection'],
  )
  // The header and the nine records: the shader reads no record past the count.
  const upload = uploaded()
  assert.ok(upload)
  assert.equal(upload.size, 416 + 9 * 48, 'the view uniform, up to its last light')
  const u = new Uint32Array(upload.data.buffer, upload.data.byteOffset, upload.size! / 4)
  const f = new Float32Array(u.buffer, u.byteOffset, u.length)
  assert.equal(u[75], 9, 'the count')
  for (let k = 0; k < 9; k++) {
    const o = PAGED_SHADOW_PROJECTION_HEADER_WORDS + 12 * k
    assert.equal(u[o + 9], 8192 + 6 * k, `light ${k}'s map`)
    assert.equal(f[o] + 0, k, `light ${k}'s position, the eye at the origin`)
  }
  assert.equal(u[PAGED_SHADOW_PROJECTION_VIEW_WORD.sunCount], 0, 'no sun among them')
  const tooMany = Array.from(
    { length: PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS + 1 },
    () => lights[0],
  )
  assert.throws(() => writePagedShadowProjectionFrame(res, { lights: tooMany } as never))
})

test('a pass is encoded for the kind of light the frame holds: suns, local lights, or both', async () => {
  const { project, computePasses, device } = projectionKit()
  const point: PagedShadowProjectionLight = {
    type: 'point',
    mapId: 8192,
    direction: [0, -1, 0],
    position: [0, 2, 3],
    radius: 10,
  }
  const dispatches = () =>
    computePasses.reduce(
      (n, { commands }) => n + commandArgs(commands, 'dispatchWorkgroups').length,
      0,
    )
  // The first frames ask the pipelines of each kind; the passes are counted once they are compiled.
  for (const pass of [[sun], [point]])
    project(pass as PagedShadowProjectionLight[], { width: 8, height: 8, camera, frameIndex: 0 })
  await pipelinesSettled(device)
  for (const [at, [pass, expected]] of [
    // The local lights' pass over the grid the marking pruned.
    [[sun], 1],
    [[point], 1],
    [[sun, point], 2],
  ].entries()) {
    const before = dispatches()
    project(pass as PagedShadowProjectionLight[], {
      width: 8,
      height: 8,
      camera,
      frameIndex: 2 + at,
    })
    assert.equal(dispatches() - before, expected)
  }
})

test('the view’s sun count is the suns at the head of its records', () => {
  const { project, upload } = projectionKit()
  const point: PagedShadowProjectionLight = {
    type: 'point',
    mapId: 8192,
    direction: [0, -1, 0],
    position: [0, 2, 3],
    radius: 10,
  }
  project([sun, sun, point])
  const data = upload()!.data
  const u = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  assert.equal(u[PAGED_SHADOW_PROJECTION_VIEW_WORD.sunCount], 2)
})

test('the ray count that bounds the loop is the kind’s, a lane’s light not being known to be the group’s', () => {
  for (const module of [SUNS, LOCALS, pagedShadowPerLightProjectionWgsl(LAYOUT)]) {
    const trace = functionsOf(wgslSource(module), ['pagedShadowTraceLight'])
    assert.match(
      trace,
      /let rays=select\(pagedShadowView\.traceRays\.y,pagedShadowView\.traceRays\.x,PAGED_SHADOW_TRACE_KINDS==1u\);/,
    )
  }
})

test('the suns’ passes answer a window from the edge bounds before its taps; the local lights’ passes read every tap', () => {
  const tested = (module: string) => module.includes('fn pagedShadowPcfEdge(')
  for (const input of ['gbuffer', 'strands', 'water'] as const)
    assert.ok(tested(pagedShadowSunsProjectionWgsl(LAYOUT, input)), `the suns’ pass over ${input}`)
  const locals = {
    onePass: LOCALS,
    strands: pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint', 'strands'),
    perLight: pagedShadowPerLightProjectionWgsl(LAYOUT),
  }
  for (const [pass, module] of Object.entries(locals))
    assert.equal(tested(module), false, `the local lights’ ${pass} pass`)
  // Every tap, as the local lights' pass read them before the bounds: the window's answer is the taps' own.
  assert.match(functionsOf(LOCALS, ['pagedShadowPcfWindow']), /let edge=PAGED_SHADOW_PCF_TAPS;/)
})

test('a blended trace given the bounds takes the suns’ test, which leaves a local map to its taps; one of no sun takes none', () => {
  const traced = (kinds: number) =>
    wgslSource(pagedShadowFragmentTraceWgsl(0, { view: 0, noise: 1 }, kinds, undefined, false, 9))
  // The suns' pass's test (`edgeTest.test.ts` runs it): a local map's window is the taps' before any read.
  const edge = functionsOf(SUNS, ['pagedShadowPcfEdge'])
  assert.ok(edge.includes('if(!(*ray).clipmap){return PAGED_SHADOW_PCF_TAPS;}'), edge)
  for (const kinds of [PAGED_SHADOW_TRACE_KINDS_SUN, PAGED_SHADOW_TRACE_KINDS_BOTH])
    assert.equal(functionsOf(traced(kinds), ['pagedShadowPcfEdge']), edge, `kinds ${kinds}`)
  const sunless = traced(PAGED_SHADOW_TRACE_KINDS_LOCAL)
  assert.equal(
    sunless.includes('fn pagedShadowPcfEdge('),
    false,
    'a trace of no sun holds the test',
  )
  assert.match(functionsOf(sunless, ['pagedShadowPcfWindow']), /let edge=PAGED_SHADOW_PCF_TAPS;/)
})

test('a local light with no ray holds its filtered read and leaves the march, never the function', () => {
  const setup = functionsOf(LOCALS, ['pagedShadowTraceLight'])
  assert.match(
    setup,
    /if\(rays==0u\)\{\n[^\n]*\n\s*else\{result=pagedShadowLocalFiltered\([^\n]*\n\s*traced=false;\n\s*\}else\{/,
  )
})

test('the view’s rays and steps are written into its uniform: a sun’s and a local light’s, the defaults without any', () => {
  const { project, upload } = projectionKit()
  const traced = () => {
    const data = upload()!.data
    const at = PAGED_SHADOW_PROJECTION_VIEW_WORD.traceRays
    return [...new Uint32Array(data.buffer, data.byteOffset + 4 * at, 4)]
  }
  project([sun])
  assert.deepEqual(traced(), [0, 0, 4, 4], 'the rays and steps of the defaults')
  const trace = {
    ...{ shadowRayCountDirectional: 4, shadowRayCountLocal: 0 },
    ...{ shadowSamplesPerRayDirectional: 2, shadowSamplesPerRayLocal: 7 },
  }
  project([sun], { trace })
  assert.deepEqual(traced(), [4, 0, 2, 7], 'a sun’s rays and steps, then a local light’s')
})

test('the view’s rays are the effective ones: the setting where the frame integrates, at least the unfiltered count where it does not, 0 staying 0', () => {
  const { project, upload } = projectionKit()
  const rays = (counts: [number, number], integrates: boolean) => {
    const trace = {
      ...{ shadowRayCountDirectional: counts[0], shadowRayCountLocal: counts[1] },
      ...{ shadowSamplesPerRayDirectional: 4, shadowSamplesPerRayLocal: 4 },
    }
    project([sun], { trace, integrates })
    const data = upload()!.data
    return [
      ...new Uint32Array(
        data.buffer,
        data.byteOffset + 4 * PAGED_SHADOW_PROJECTION_VIEW_WORD.traceRays,
        2,
      ),
    ]
  }
  assert.deepEqual(rays([1, 4], true), [1, 4], 'an integrated frame: the setting')
  assert.deepEqual(
    rays([1, 4], false),
    [PAGED_SHADOW_UNFILTERED_RAYS, PAGED_SHADOW_UNFILTERED_RAYS],
    'a frame that does not: at least the unfiltered count',
  )
  assert.deepEqual(
    rays([0, 16], false),
    [0, 16],
    'no ray stays none, a count over the floor its own',
  )
})

test('a trace takes the view’s rays and steps for its kind of light, the filtered read where its rays are 0', () => {
  // A projection pass reads its rays from the kind of light it traces (the loop they bound); a
  // fragment's lone trace from the light itself.
  const rays = (kind: string) =>
    `let rays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,${kind});`
  for (const pass of [SUNS, LOCALS, pagedShadowPerLightProjectionWgsl(LAYOUT)])
    assert.ok(
      functionsOf(pass, ['pagedShadowTraceLight']).includes(rays('PAGED_SHADOW_TRACE_KINDS==1u')),
    )
  assert.ok(
    functionsOf(LONE, ['pagedShadowTraceLight']).includes(
      rays('directional').replace('let rays', 'let viewRays'),
    ),
  )
  const trace = functionsOf(SUNS, ['pagedShadowTraceLight'])
  for (const text of [
    'var stepCount=i32(select(pagedShadowView.traceRays.w,pagedShadowView.traceRays.z,directional));',
    'for(var i=0u;i<rays;i++){',
    'ditherWorld=pagedShadow.traceDitherLocal*pd.ditherTexels*texel;',
    'else{result=pagedShadowLocalFiltered(lightMap,startOffset,n,pixel.sceneDepth,pixel.info.opacity<0.0);}',
    'if(directional){result=pagedShadowSunFiltered(lightMap,lightMap.pInMap+axis*startOffset,n,pixel.info.opacity<0.0);}',
    'ditherUv=pagedShadowSunDitherUv(pd,length(viewPosition));',
  ])
    assert.ok(trace.includes(text), text)
  assert.doesNotMatch(
    SUNS,
    /PAGED_SHADOW_TRACE_RAYS|PAGED_SHADOW_TRACE_STEPS/,
    'no constant of the shader',
  )
})
