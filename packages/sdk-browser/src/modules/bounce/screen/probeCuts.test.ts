// The screen probes' cut points, which the bench's dissection stops a kernel at to tell its steps apart
// (`node bench/dawn/run.ts <page> --dissect "screen probes"`): the short-range occlusion's, the
// integration's and the temporal pass's, in every program a level compiles, in the order a thread
// runs them, each variant one a device takes as far as its names go (`cutLines.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutsOf } from '../../../../../../bench/dawn/passes/shaderCuts.ts'
import { screenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { assertCutsHold, cutFault } from '../../../lighting/shadows/vsm/render/cutLines.fixture.ts'
import { kernelShapeOf, screenProbeSources } from './kernels.ts'
import { occlusionShader } from './occlusionWgsl.ts'

/** The occlusion's steps, cut in its kernel's own body: the surface read, the search of every slice
 *  (`spSliceArcs`, a helper the slice loop goes on after: no cut of its own), then the stores. */
const OCCLUSION_CUTS = ['surface', 'searched']
/** The integration's, in the cell's body (`spIntegrateCell`, the last statement of every caller): the
 *  surface read, what the probes give the pixel (`spIntegrate`, whose caller stores after it: no cut
 *  of its own), then the stores. */
const INTEGRATE_CUTS = ['surface', 'integrated']
/** The temporal pass's: the surface, the fresh light, the history reprojected, its frames, the blend,
 *  the words, the stores. */
const TEMPORAL_CUTS = ['surface', 'fresh', 'reproject', 'history', 'blend', 'pack']

/** Each level's kernels, and the switches that change the occlusion's text. */
const VARIANTS = [
  ...(['high', 'ultra', 'cinematic'] as const).map((level) => ({ screenProbes: level })),
  { screenProbes: 'ultra' as const, screenProbeShortRangeGI: true },
  { screenProbes: 'ultra' as const, screenProbeOcclusionVisibilityBitmask: true },
  { screenProbes: 'ultra' as const, screenProbeIntegrationTileClassification: false },
]

test('every screen probe program a level compiles carries its cuts in the order its threads run them', () => {
  for (const asked of VARIANTS) {
    const shape = kernelShapeOf(screenProbeSettings(asked))
    const sources = screenProbeSources(shape, undefined, 0, 'none', 'polyfill', false)
    const where = JSON.stringify(asked)
    assertCutsHold(sources.occlusion.code, OCCLUSION_CUTS, `occlusion ${where}`)
    assertCutsHold(
      occlusionShader(shape.occlusion, shape.samples, true),
      OCCLUSION_CUTS,
      `overflow occlusion ${where}`,
    )
    const integrate = sources.integrate ?? sources.integrateEvery
    assert.ok(integrate, where)
    assertCutsHold(integrate.code, INTEGRATE_CUTS, `integration ${where}`)
    assertCutsHold(sources.temporal.code, TEMPORAL_CUTS, `temporal ${where}`)
  }
})

test('the kernels the cuts are not written for carry none: the dissection takes the cut ones alone', () => {
  const shape = kernelShapeOf(screenProbeSettings({ screenProbes: 'ultra' }))
  const sources = screenProbeSources(shape, undefined, 0, 'none', 'polyfill', false)
  const cut = Object.entries(sources)
    .filter(([, source]) => source && cutsOf(source.code).length)
    .map(([name]) => name)
    .sort()
  assert.deepEqual(cut, ['integrate', 'occlusion', 'temporal'])
})

test('a cut in a helper whose caller goes on after the call is refused: it would end no kernel', () => {
  const shape = kernelShapeOf(screenProbeSettings({ screenProbes: 'ultra' }))
  const sources = screenProbeSources(shape, undefined, 0, 'none', 'polyfill', false)
  // `spIntegrate`'s caller stores its texel after the call; the occlusion's slice loop sums
  // and stores after `spSliceArcs`.
  const helpers = [
    [sources.integrate!.code, ' let depth=spDepthOf(s.P);\n', 'SpIntegrated(vec4f(0.0),0u,0u,0.0)'],
    [
      sources.occlusion.code,
      ' let sinNormal=sin(angle);\n',
      'SpSlice(vec2f(0.0),vec3f(0.0),vec3f(0.0))',
    ],
  ] as const
  for (const [code, after, value] of helpers) {
    assert.ok(code.includes(after), after)
    const planted = code.replace(after, `${after} // @cut inner -> ${value} keep: ;\n`)
    const inner = cutsOf(planted).find((c) => c.name === 'inner')!
    assert.match(cutFault(planted, inner), /whose caller goes on after the call/)
  }
})
