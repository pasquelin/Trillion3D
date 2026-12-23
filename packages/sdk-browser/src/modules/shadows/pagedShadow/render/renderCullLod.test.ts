// The second cull asks a cluster's own error alone, the first having chosen its level of detail: for every
// cluster the first draws, the answer is the whole verdict's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowRenderCullWgsl } from './renderCullWgsl.ts'

test('a cluster the first cull draws is behind exactly where its own error shows', () => {
  const code = pagedShadowRenderCullWgsl(
    pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, occlusion: true }),
  )
  const C = wgslConstants(code)
  const is = shaderRun<{
    pagedShadowRenderLodAt(cand: object, own: number, parent: number, focal: number): number
    pagedShadowRenderErrorShows(scale: number, error: number, focal: number): boolean
  }>(code, ['pagedShadowRenderLodAt', 'pagedShadowRenderErrorShows', 'drawsCompared'], {
    ...C,
    params: { threshold: 1 },
  })
  const values = [0, 0.5, 1, 2],
    seen = new Map<number, number>()
  for (const own of values)
    for (const parent of [-1, ...values])
      for (const ownScale of values)
        for (const parentScale of values)
          for (const flags of [0, C.PAGED_SHADOW_RENDER_CAND_CHILD_RESIDENT]) {
            const verdict = is.pagedShadowRenderLodAt(
              { errors: [own, parent], flags },
              ownScale,
              parentScale,
              1,
            )
            seen.set(verdict, (seen.get(verdict) ?? 0) + 1)
            if (verdict === C.PAGED_SHADOW_RENDER_LOD_NOT_DRAWN) continue
            const behind = is.pagedShadowRenderErrorShows(ownScale, own, 1)
            assert.equal(verdict === C.PAGED_SHADOW_RENDER_LOD_BEHIND, behind)
          }
  assert.equal(seen.size, 3, 'every verdict met')
  // The second cull reads that error alone: no parent's scale is worked out for it.
  assert.match(
    code,
    /if\(second\)\{\s*if\(pagedShadowRenderErrorShows\(ownScale,cand\.errors\.x,focal\)\)\{lod=PAGED_SHADOW_RENDER_LOD_BEHIND;\}\s*\}else\{/,
  )
})
