// The order of the stochastic light's passes: its generation picks the lights of the tiles in the place of the cull, the light tiles are placed and
// compacted, the masks (and the masks of the lights apart from the atlas) follow, then the traces of the samples are compacted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { directPasses } from './passes.ts'
import { encodingOf } from './encoding.fixture.ts'

/** The entries of the pipelines the direct passes set, in their order, with the stochastic light or
 *  without it. */
function run(stochastic: boolean) {
  const calls: string[] = []
  const e = encodingOf(
    (kernels) => ({
      standalone: { passes: [], flags: {}, given: undefined },
      traced: {
        kernels,
        buffers: { masks: {}, traces: {} },
        sceneTrace: { maskReads: { color: { views: [], pages: { buffer: {} } }, sampler: {} } },
        views: {},
      },
      stochastic: stochastic
        ? {
            kernels,
            buffers: { samples: {}, resolved: {}, history: [{}, {}] },
            read: 0,
            temporal: false,
          }
        : undefined,
    }),
    calls,
  )
  directPasses(e)
  return calls
}

test('the stochastic generation takes the cull’s place, before the light tiles are placed, and the traces are compacted after the masks', () => {
  const calls = run(true)
  assert.ok(!calls.includes('cullLights'))
  assert.ok(
    !calls.includes('tileDepthRanges'),
    'no depth range pass: the tile’s box is the imprint’s whole depth',
  )
  const at = (entry: string) => calls.indexOf(entry)
  assert.ok(at('lightTilesClear') < at('stochasticGenerate'))
  assert.ok(at('stochasticGenerate') < at('lightTilesOffsets'))
  assert.ok(at('lightTilesCompact') < at('shadowMaskLights'))
  assert.ok(at('shadowMaskRect') < at('stochasticCompact'))
  assert.ok(at('stochasticCompact') < at('stochasticShade'))
})

test('without the stochastic light the cull picks the lights', () => {
  const calls = run(false)
  assert.ok(calls.includes('cullLights'))
  assert.ok(!calls.includes('stochasticGenerate'))
})
