// The cull leaves a candidate out of a light whose light groups it shares none of
// (`renderCullWgsl.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowRenderCullWgsl } from './renderCullWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

const CULL = pagedShadowRenderCullWgsl(SUNS_LAYOUT)

// A caster shares a light group with a light or casts none into its maps: the cull leaves a
// candidate out of a light whose channels it has none of (`pagedShadowRenderCullCandidate`).
test('a caster in none of the light’s light groups is left out of its maps', () => {
  const C = wgslConstants(CULL)
  const views: number[][] = []
  const run = (casterChannels: number, lightChannels: number) => {
    const called: unknown[][] = []
    const flags = casterChannels << C.PAGED_SHADOW_RENDER_CAND_CHANNELS_SHIFT!
    const cand = {
      ...{ c: [0, 0, 0, 1], l: [0, 0, 0], a0: [1, 0, 0], a1: [0, 1, 0], a2: [0, 0, 1] },
      flags,
    }
    views.length = 0
    views.push([0, 1, 0, lightChannels << C.PAGED_SHADOW_RENDER_VIEW_CHANNELS_SHIFT!])
    const { pagedShadowRenderCullCandidate } = shaderRun<{
      pagedShadowRenderCullCandidate(...a: unknown[]): void
    }>(CULL, ['pagedShadowRenderCullCandidate'], {
      ...C,
      counts: [1, 0, 0, 0, 1],
      candidates: [cand],
      views,
      params: { viewCount: 1 },
      atomicLoad: (p: { get: () => number }) => p.get(),
      pagedShadowHandleFromId: (id: number) => ({ id }),
      pagedShadowProjectionOf: () => ({
        ...{ firstPerson: false, lightRange: 1e9 },
        ...{ originShiftHigh: [0, 0, 0], originShiftLow: [0, 0, 0] },
      }),
      pagedShadowRenderCullViews: (...args: unknown[]) => called.push(args),
    })
    pagedShadowRenderCullCandidate([0, 0, 0], [1, 1, 1], 0, C.PAGED_SHADOW_RENDER_CULL_ALL)
    return called.length
  }
  assert.equal(run(0b001, 0b001), 1, 'the default channel, shared')
  assert.equal(run(0b011, 0b010), 1, 'one channel of two shared')
  assert.equal(run(0b001, 0b110), 0, 'none shared: left out')
  assert.equal(run(0, 0b111), 0, 'a caster in no channel casts into none')
})
