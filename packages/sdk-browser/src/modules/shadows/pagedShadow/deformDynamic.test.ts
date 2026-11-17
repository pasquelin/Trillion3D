// A deformed caster invalidates the pages it draws only while its placement moves: a still one,
// turned static after `shadowCacheFramesStaticThreshold` frames, would otherwise stale its static pages
// each frame it draws them, and draw them again every frame (S14). A placement says it deforms by
// a bit of its word (`MOBILITY_DEFORMS`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { MOBILITY_DEFORMS, MOBILITY_MOVING } from '../../../lighting/shadows/mobilityBits.ts'
import { pagedShadowRenderBinWgsl } from './render/renderBinWgsl.ts'
import { pagedShadowRenderCandidatesWgsl } from './render/renderCandidatesWgsl.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'

const candidates = pagedShadowRenderCandidatesWgsl(),
  { PAGED_SHADOW_RENDER_CAND_DYNAMIC, PAGED_SHADOW_RENDER_CAND_DEFORMING } =
    wgslConstants(candidates)
const { pagedShadowRenderCandidateFlags } = shaderRun<{
  pagedShadowRenderCandidateFlags: (word: number) => number
}>(candidates, ['pagedShadowRenderCandidateFlags'], {
  PAGED_SHADOW_RENDER_CAND_DYNAMIC,
  PAGED_SHADOW_RENDER_CAND_DEFORMING,
})
const { pagedShadowRasterMarkBits } = shaderRun<{
  pagedShadowRasterMarkBits: (...a: boolean[]) => number
}>(
  pagedShadowRenderBinWgsl(
    pagedShadowLayout({
      coverMode: 'suns',
      fullMapCapacity: 1,
    }),
  ),
  ['pagedShadowRasterMarkBits'],
  {},
)

/** The slices `pagedShadowFoldRasterMarks` reads: dirty dynamic, dirty static, then the two
 *  invalidations. */
const DIRTY_STATIC = 1 << 1,
  STALE_DYNAMIC_MARK = 1 << 2,
  STALE_STATIC_MARK = 1 << 3

/** What `pagedShadowRenderCull` makes of a caster's candidate flags in a cached view: its slice and the
 *  mark-page-dirty flags of every page it draws. */
function cull(word: number) {
  const flags = pagedShadowRenderCandidateFlags(word),
    staticLayer = (flags & PAGED_SHADOW_RENDER_CAND_DYNAMIC) === 0
  const dirty = pagedShadowRasterMarkBits(
    staticLayer,
    (flags & PAGED_SHADOW_RENDER_CAND_DEFORMING) !== 0,
    false,
    false,
  )
  return { staticLayer, dirty }
}

test('a deformed caster of a still placement is dynamic and invalidates its dynamic pages alone', () => {
  const { staticLayer, dirty } = cull(MOBILITY_DEFORMS)
  assert.equal(staticLayer, false)
  assert.equal(dirty & STALE_DYNAMIC_MARK, STALE_DYNAMIC_MARK)
  assert.equal(dirty & STALE_STATIC_MARK, 0, 'its static pages stay cached')
})

test('a deformed caster of a moving placement is dynamic and invalidates its dynamic pages alone', () => {
  const { staticLayer, dirty } = cull(MOBILITY_MOVING | MOBILITY_DEFORMS)
  assert.equal(staticLayer, false)
  assert.equal(dirty & STALE_DYNAMIC_MARK, STALE_DYNAMIC_MARK)
  assert.equal(dirty & STALE_STATIC_MARK, 0)
})

test('a caster neither deformed nor moving is unchanged: static, no invalidation', () => {
  assert.deepEqual(cull(0), { staticLayer: true, dirty: DIRTY_STATIC })
  assert.deepEqual(cull(MOBILITY_MOVING), { staticLayer: false, dirty: 1 })
})

test('an offset allowed where nothing invalidates marks the page; a level of detail behind adds its own mark', () => {
  const OFFSET = 16,
    LOD_BEHIND = 32
  assert.equal(pagedShadowRasterMarkBits(false, false, true, false), 1 | OFFSET)
  assert.equal(
    pagedShadowRasterMarkBits(true, true, true, false) & OFFSET,
    0,
    'invalidating: the stale bit',
  )
  assert.equal(pagedShadowRasterMarkBits(true, false, false, true), 2 | LOD_BEHIND)
})
