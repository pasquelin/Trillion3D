// The projection's trace in the passes: the ray count that bounds the loop, the edge bounds before
// the suns' taps, a local light with no ray, and the view's rays and steps written into its uniform.
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { pagedShadowLocalsProjectionWgsl, pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'
import { pagedShadowPerLightProjectionWgsl } from './perLightProjectionWgsl.ts'
import { pagedShadowFragmentTraceWgsl } from '../../../../lighting/direct/shadowTraceWgsl.ts'
import {
  PAGED_SHADOW_TRACE_KINDS_BOTH,
  PAGED_SHADOW_TRACE_KINDS_LOCAL,
  PAGED_SHADOW_TRACE_KINDS_SUN,
} from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_WORD } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { pagedShadowProjectionStages } from './projectionPipelines.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { sun } from './projectionScene.fixture.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../../../sdk-core/src/contracts/shadowMapOptions.ts'
import { LAYOUT, LOCALS, LONE, SUNS } from './projectionPasses.fixture.ts'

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

test('suns that trace no ray are projected by a pipeline without the march, both made with the set: a change of the count compiles nothing', async () => {
  const kit = projectionKit()
  const { device, res, project } = kit
  await Promise.all(
    pagedShadowProjectionStages(device, res.layout, 'rg32uint').map((stage) => stage.prepare()),
  )
  await pipelinesSettled(device)
  const constantsOf = (shadowRayCountDirectional: number, light = sun) => {
    const passes = kit.computePasses.length
    const trace = {
      ...{ shadowRayCountDirectional, shadowRayCountLocal: 0 },
      ...{ shadowSamplesPerRayDirectional: 4, shadowSamplesPerRayLocal: 4 },
    }
    project([light], { trace })
    const [set] = commandArgs(kit.computePasses[passes].commands, 'setPipeline')
    return (set[0] as { constants?: object }).constants
  }
  const compiled = kit.computePipelines.length
  const rayless = { PAGED_SHADOW_RAYLESS: 1, PAGED_SHADOW_FIRST_PERSON: 0 }
  assert.deepEqual(constantsOf(0), rayless, 'no ray: no march')
  assert.equal(constantsOf(4), undefined, 'rays: the march')
  assert.deepEqual(constantsOf(0), rayless, 'none again')
  assert.equal(kit.computePipelines.length, compiled, 'nothing compiled in play')
  // A sun with a first-person clipmap keeps its second trace: the whole pipeline until its own is compiled, never the one without it.
  const held = { ...sun, firstPersonMapId: 3 }
  assert.equal(constantsOf(0, held), undefined, 'the whole pipeline meanwhile')
  await pipelinesSettled(device)
  assert.deepEqual(constantsOf(0, held), { PAGED_SHADOW_RAYLESS: 1 }, 'the clipmap merged in')
  assert.deepEqual(constantsOf(0), rayless, 'compiled out once it is gone')
  assert.match(SUNS, /override PAGED_SHADOW_FIRST_PERSON:bool=true;/)
  assert.match(SUNS, /override PAGED_SHADOW_RAYLESS:bool=false;/)
  assert.match(
    SUNS,
    /let rays=select\(rays,0u,PAGED_SHADOW_RAYLESS\);\n[^\n]*\n[^\n]*\n\s*if\(rays==0u\)\{/,
  )
  assert.doesNotMatch(LOCALS, /PAGED_SHADOW_RAYLESS/)
})
