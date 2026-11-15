// A transparent fragment the material rejects — its alpha test, the side a doubtful triangle does
// not draw, a dashed line's gap — reads its base colour and nothing more: no map, no light. A
// `discard` alone only demotes the invocation to a helper, which a backend runs to its end; the
// blend and transmissive stages return after it, their prologue's verdict (`blendLayer`,
// `transmitSurface`). Every derivative is taken before
// that return, in uniform control flow, so a kept fragment's quad reads the derivatives it read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { functionsOf } from '../materials/texture/shaderRule.fixture.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { blendShader } from './shader.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { FLAG_UNLIT_VIEW } from '../visibility/types.ts'
import { FACING_SHIFT } from './facing.ts'
import { NO_SHADING_MODEL } from '../lighting/direct/shadingModelScope.fixture.ts'
import type { Blending } from '../../../sdk-core/src/world/constants/index.ts'
import { BLEND_MODE, BLEND_MODES } from '../materials/surface/materialBlending.ts'
import { MATERIAL_FLAG } from '../materials/table/materialLayout.ts'
import { TRI_MATERIAL_SHIFT } from './vertexReadsWgsl.ts'

const DERIVATIVE = /\b(?:dpdx|dpdy|fwidth)(?:Fine|Coarse)?\(|\btextureSample(?:Bias|Compare)?\(/
// The first test a stage returns at: the material's coverage (\`blendKeeps\`, through the layer's
// prologue \`blendLayer\` or \`transmitSurface\`), or a distortion's ior before it.
const COVERAGE = /if\([^{]*\)\{discard;return /
const STAGES = blendShader({}, { stage: transmitWgsl({}, false) })
/** The front stage's modules, one for each of what its pass writes (`frontStage.ts`). */
const FRONTS = ([0, 1, 2] as const).map((outputs) => blendFrontShader(outputs))

test('the blend and transmissive stages take every derivative before their coverage test returns', () => {
  const taking = [...STAGES.matchAll(/fn (\w+)\(/g)]
    .map(([, name]) => name)
    .filter((name) => DERIVATIVE.test(functionsOf(STAGES, [name])))
  // The layers' motion stages share the responsiveness stages' head (`layerHead`): the derivatives
  // and the gradients, then the coverage's return; after it, the motion of the point the vertex stage
  // handed down (`layerMotionOf`) takes none.
  assert.deepEqual(taking, [
    'blendGrads',
    'blendFragment',
    'fsBlendCoverageBody',
    'fsBlendMovedBody',
    'fsBlendResponsiveBody',
    'transmitFragment',
    'fsTransmitCoverageBody',
    'fsTransmitMovedBody',
    'fsTransmitResponsiveBody',
  ])
  for (const [stage, text] of [
    ['blendFragment', STAGES],
    ['fsBlendCoverageBody', STAGES],
    ['fsBlendMovedBody', STAGES],
    ['fsBlendResponsiveBody', STAGES],
    ['transmitFragment', STAGES],
    ['fsTransmitMovedBody', STAGES],
    ['fsTransmitResponsiveBody', STAGES],
    ['fsTransmitCoverageBody', STAGES],
    ['fsDistortion', STAGES],
    ...FRONTS.map((front) => ['fsFront', front]),
  ]) {
    const body = functionsOf(text, [stage]),
      coverage = body.search(COVERAGE)
    assert.ok(coverage > 0, `${stage} returns at its coverage test`)
    assert.ok(body.indexOf('blendGrads(in)') < coverage, `${stage} takes the derivatives first`)
    assert.doesNotMatch(body.slice(coverage), DERIVATIVE)
  }
})

/** The blend fragment stage run in JavaScript, its reads and lights counted. */
function runBlendFragment(
  alpha: number,
  flags: number,
  facing = 0,
  dash = [0, 0],
  { cutoff = 0.5, mode = 'normal' as Blending, tri = 0, view = 0 } = {},
) {
  const counts = { color: 0, data: 0, lights: 0, discarded: 0 }
  const names = [
    'blendFragment',
    'blendGrads',
    'blendBase',
    'blendKeeps',
    'blendAlpha',
    'blendSampled',
    'blendSurface',
    'blendGeometricNormal',
    'facingDiscarded',
    'lineDash',
    'floorMod',
    'modelFlag',
    'blendLit',
    'blendToEye',
    // The lobeless program's stand-ins: no record read, no lobe set, the surface's own reflectance.
    'blendPhysicalBegin',
    'blendLobes',
    'indirectF0',
    'litSurface',
    'ormRoughness',
    'ormMetalness',
    'ormOcclusion',
    'normalCurvatureRoughness',
    'lobeRoughness',
    'bendNormal',
    'preExposed',
    'preExposedClipped',
  ]
  const zero = (v: number[]) => v.map(() => 0)
  const lit = () => (counts.lights++, [0.25, 0.25, 0.25])
  const scope = {
    discarded: () => void counts.discarded++,
    dpdx: zero,
    dpdy: zero,
    fwidth: zero,
    colorSample: () => (counts.color++, [0.5, 0.5, 0.5, alpha]),
    dataSample: () => (counts.data++, [1, 1, 1, 1]),
    blendRequest: () => 7,
    unitOrZero: (v: number[]) => v,
    declaredLighting: lit,
    // The bounce and the reflection, two light terms of one call.
    forwardIndirect: () => [lit(), lit()],
    environmentLighting: lit,
    fogged: (rgb: number[]) => rgb,
    blendFog: () => [0, 0, 0, 1],
    displayRoute: () => ({ keep: 1, tint: [1, 1, 1, 1], add: [0, 0, 0, 0] }),
    reflectionFrontOut: () => [0, 0, 0, 0],
    // The diagnostic palettes' lookups, never reached by a beauty item.
    diagnosticLevel: () => [0, 0, 0],
    diagnosticHlod: () => [0, 0, 0],
    // The view of the lit image the layers show a term of (`BlendView.lightView`): none, the lit image itself, unless asked.
    uni: {
      camPos: [0, 0, 5, 1],
      viewport: [64, 64],
      eye: [0, 0, 5],
      preExposure: 1,
      lightView: view,
    },
    surfaceModel: 0,
    ...NO_SHADING_MODEL,
    thinSubsurface: [0, 0, 0],
    [BLEND_MODE]: BLEND_MODES.indexOf(mode),
  }
  // `discard` demotes and goes on: counted, it runs as a helper would. The program of a scene
  // without lobes: a lobed one sets none on a fragment whose item names no record.
  const text = blendShader({ lobeless: true }).replace(/\bdiscard;/g, 'discarded();')
  const run = shaderRun<{ blendFragment: (...a: unknown[]) => { color: number[] } }>(
    text,
    names,
    scope,
  )
  const fragment = {
    ids: [1, flags, 0],
    uv: [0.25, 0.75],
    view: [0, 0, 0],
    bary: [1, 0, 0],
    color: [1, 1, 1, 1],
    alphaAo: [cutoff, 1, ...dash],
    words: [tri, 0, facing << FACING_SHIFT],
    maps: [2, 3, 0, 4],
    pbr: [0.5, 0.25, 1, 1],
    emissive: [0, 0, 0, 0],
    normal: [0, 0, 1, 0],
    tangent: [1, 0, 0, 0],
    bitangent: [0, 1, 0, 0],
    position: [10, 10, 0.5, 1],
  }
  const out = run.blendFragment(fragment, true, 0)
  return { counts, out }
}

test('a fragment the material rejects reads its base colour alone, and lights nothing', () => {
  const LIT = 1
  // Below the alpha test, the side a doubtful front face does not draw, a dash's gap.
  for (const rejected of [
    runBlendFragment(0.25, LIT),
    runBlendFragment(1, LIT, 1),
    runBlendFragment(1, LIT, 0, [0.1, 0.5]),
    // Under a view of the lit image (the lighting view's code) too: the coverage returns before the view's term is asked.
    runBlendFragment(0.25, LIT, 0, [0, 0], { view: 3 }),
  ])
    assert.deepEqual(rejected.counts, { color: 1, data: 0, lights: 0, discarded: 1 })
  // A kept fragment reads its three maps and lights itself: four light terms, the bounce and the
  // reflection of one call, nothing discarded.
  assert.deepEqual(runBlendFragment(1, LIT).counts, { color: 1, data: 3, lights: 4, discarded: 0 })
  const unlit = runBlendFragment(0.75, FLAG_UNLIT_VIEW)
  assert.deepEqual(unlit.counts, { color: 1, data: 3, lights: 0, discarded: 0 })
  assert.deepEqual(unlit.out.color, [0.5, 0.5, 0.5, 0.75])
})

test('a fragment of no opacity lights nothing, where its opacity weighs what it lays', () => {
  const LIT = 1
  const clear = { color: 1, data: 0, lights: 0, discarded: 1 }
  for (const mode of ['normal', 'additive'] as const)
    assert.deepEqual(runBlendFragment(0, LIT, 0, [0, 0], { cutoff: 0, mode }).counts, clear)
  // The modes that do not weigh by it still lay the fragment, and a sky surface is opaque whatever its base alpha.
  const kept = { color: 1, data: 3, lights: 4, discarded: 0 }
  assert.deepEqual(
    runBlendFragment(0, LIT, 0, [0, 0], { cutoff: 0, mode: 'multiply' }).counts,
    kept,
  )
  const sky = MATERIAL_FLAG.sky << TRI_MATERIAL_SHIFT
  assert.deepEqual(runBlendFragment(0, LIT, 0, [0, 0], { cutoff: 0, tri: sky }).counts, kept)
})
