// The screen probes' cut points, which the bench's dissection stops a kernel at to tell its steps apart
// (`node bench/dawn/run.ts <page> --dissect "screen probes"`): the short-range occlusion's, the
// integration's and the temporal pass's, in every program a level compiles, in the order a thread
// runs them, each variant one a device takes as far as its names go (`cutLines.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutsOf } from '../../../../../../bench/dawn/passes/shaderCuts.ts'
import { screenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { assertCutsHold } from '../../shadows/vsm/render/cutLines.fixture.ts'
import { kernelShapeOf, screenProbeSources } from './kernels.ts'
import { occlusionShader } from './occlusionWgsl.ts'

/** The occlusion's steps: a slice's frame, its horizons' samples, their arcs, its bent normal (past
 *  the last slice cut), then the pixel's stores. The bitmask's slices have no horizons. */
const OCCLUSION_CUTS = ['slice', 'horizons', 'arcs', 'searched']
const BITMASK_CUTS = ['slice', 'searched']
/** The integration's: the probes picked, the diffuse light, the rough specular, the back, the stores. */
const INTEGRATE_CUTS = ['picked', 'diffuse', 'rough', 'integrated']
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
    const occlusion = shape.occlusion.bitmask ? BITMASK_CUTS : OCCLUSION_CUTS
    assertCutsHold(sources.occlusion.code, occlusion, `occlusion ${where}`)
    assertCutsHold(
      occlusionShader(shape.occlusion, shape.samples, true),
      occlusion,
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
