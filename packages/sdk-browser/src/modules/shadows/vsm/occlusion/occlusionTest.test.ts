// The occlusion's tests in the culls (`occlusionTestWgsl.ts`, `../render/renderCullWgsl.ts`): the
// pyramid read at each page's place, the first cull's holds, a moved caster tested where the
// previous image drew it. Split from `../../../../lighting/shadows/vsm/rasterSkips.test.ts` by subject, as the bound on a test
// file's lines asks.

import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { CULL, clipBox, occlusionScene } from './occlusionTest.fixture.ts'

// The occlusion test (`occlusion/occlusionTestWgsl.ts`): the rect at the pyramid level where it spans 4 texels, tested page by
// page at each page's physical place; visible where the caster is not farther than the least of
// those texels, on a page whose marks hold the layer tested and that the table maps at this mip. A
// page mapped only coarser, or not marked for the test, hides it: unmapped counts as occluded.
test('the occlusion test reads the pyramid at each page’s physical place: visible, hidden, unmapped', () => {
  const C = wgslConstants(CULL)
  const run = shaderRun<{
    vsmScreenRect(
      viewRect: number[],
      cull: object,
    ): { pixels: number[]; texels: number[]; level: number; depth: number }
    vsmPagesVisible(
      h: object,
      mip: number,
      rect: object,
      mask: number,
      staticLayer: boolean,
    ): boolean
    vsmHiddenNow(
      h: object,
      mip: number,
      cull: object,
      texels: number,
      clipped: number[],
      mask: number,
      s: boolean,
    ): boolean
  }>(CULL, ['vsmScreenRect', 'vsmPagesVisible', 'vsmHiddenNow'], occlusionScene())
  const map = { id: 0, tableOrigin: 0, finestMip: 0 }
  const view = [0, 0, 16384, 16384]
  const rect = (depth: number, x0 = 400, y0 = 650, x1 = 420, y1 = 660) =>
    run.vsmScreenRect(view, clipBox(x0, y0, x1, y1, depth))
  const r = rect(0.6)
  assert.deepEqual([r.pixels, r.texels, r.level], [[400, 650, 420, 660], [50, 81, 52, 82], 2])
  const stale = C.VSM_PAGE_DYNAMIC_STALE
  assert.equal(
    run.vsmPagesVisible(map, 0, rect(0.6), stale, false),
    true,
    'nearer than the pyramid',
  )
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.5), stale, false), true, 'as deep: visible')
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.4), stale, false), false, 'behind it: hidden')
  assert.equal(
    run.vsmPagesVisible({ ...map, id: 0xffffffff }, 0, rect(0.4), stale, false),
    true,
    'no map, no test',
  )
  // Page (4, 5) is mapped at a coarser mip: no pyramid of its own, it hides what lies on it.
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.9, 520, 650, 530, 660), stale, false), false)
  // Page (3, 6): its pyramid would show the caster, but the layer tested is not stale on it.
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.9, 400, 770, 410, 780), stale, false), false)
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.9, 400, 770, 410, 780), 0xffffffff, false), true)
  // Across pages (3, 5) and (4, 5): visible on the first, so visible.
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.6, 500, 650, 520, 660), stale, false), true)
  assert.equal(run.vsmPagesVisible(map, 0, rect(0.4, 500, 650, 520, 660), stale, false), false)
  // The second cull: hidden behind the pyramid, but never a box past the near plane.
  const box = clipBox(400, 650, 420, 660, 0.4)
  assert.equal(run.vsmHiddenNow(map, 0, box, 16384, [400, 650, 420, 660], stale, false), true)
  assert.equal(
    run.vsmHiddenNow(map, 0, { ...box, pastNear: true }, 16384, [400, 650, 420, 660], stale, false),
    false,
  )
})

// The invalidation's test of one page (`vsmPageVisibleHzb`): the rect held at its page level, read at the page's
// physical place; a page the table does not map at this mip is seen when unmapped counts as visible.
test('the page test of the invalidation: seen where the pyramid shows the rect, or where nothing maps the page', () => {
  const run = shaderRun<{
    vsmScreenRect(viewRect: number[], cull: object): object
    vsmPageLevelRect(rect: object): object
    vsmPageVisibleHzb(
      h: object,
      mip: number,
      rect: object,
      x: number,
      y: number,
      unmappedOccluded: boolean,
      staticLayer: boolean,
    ): boolean
  }>(CULL, ['vsmScreenRect', 'vsmPageLevelRect', 'vsmPageVisibleHzb'], occlusionScene())
  const map = { id: 0, tableOrigin: 0, finestMip: 0 }
  const rect = (depth: number) =>
    run.vsmPageLevelRect(
      run.vsmScreenRect([0, 0, 16384, 16384], clipBox(400, 650, 420, 660, depth)),
    )
  assert.equal(
    run.vsmPageVisibleHzb(map, 0, rect(0.6), 3, 5, false, true),
    true,
    'nearer than the pyramid',
  )
  assert.equal(run.vsmPageVisibleHzb(map, 0, rect(0.4), 3, 5, false, true), false, 'behind it')
  // Page (4, 5) is mapped at a coarser mip only: seen when unmapped is visible (the invalidation), hidden when not (the cull).
  assert.equal(run.vsmPageVisibleHzb(map, 0, rect(0.4), 4, 5, false, true), true)
  assert.equal(run.vsmPageVisibleHzb(map, 0, rect(0.4), 4, 5, true, true), false)
})

// A box too wide for a test of its pages (`vsmBoxPastPageLevel`, the shadow views' descent's): its
// rect past the pyramid level where a page is 4x4 texels (`vsmPastPageLevel`), the level
// `vsmPageLevelRect` holds a rect at. In a 16 384-pixel mip, one page wide (128 pixels) is level 4,
// tested; two pages wide is level 5, past it; a district's box, the whole mip, far past it.
test('a box wider than a page lies past the page level, where the pages hold a rect', () => {
  const run = shaderRun<{
    vsmScreenRect(viewRect: number[], cull: object): { level: number }
    vsmPageLevelRect(rect: object): { level: number; texels: number[] }
    vsmBoxPastPageLevel(cull: object, levelTexels: number): boolean
  }>(CULL, ['vsmScreenRect', 'vsmPageLevelRect', 'vsmBoxPastPageLevel'], occlusionScene())
  const view = [0, 0, 16384, 16384]
  const page = clipBox(128, 128, 255, 255, 0.5)
  const twoPages = clipBox(128, 128, 383, 255, 0.5)
  assert.deepEqual(
    [run.vsmScreenRect(view, page).level, run.vsmScreenRect(view, twoPages).level],
    [4, 5],
  )
  assert.equal(run.vsmBoxPastPageLevel(page, 16384), false, 'one page wide: tested')
  assert.equal(run.vsmBoxPastPageLevel(twoPages, 16384), true, 'two pages wide: past it')
  assert.equal(run.vsmBoxPastPageLevel(clipBox(400, 650, 420, 660, 0.5), 16384), false)
  assert.equal(run.vsmBoxPastPageLevel(clipBox(0, 0, 16383, 16383, 0.5), 16384), true)
  // A box two pages wide in the mip spans one page of a mip of half its side: tested there.
  assert.equal(run.vsmBoxPastPageLevel(clipBox(256, 256, 511, 511, 0.5), 16384), true)
  assert.equal(run.vsmBoxPastPageLevel(clipBox(256, 256, 511, 511, 0.5), 8192), false)
  // The pages hold a rect past that level at it: one rule for both.
  const held = run.vsmPageLevelRect(run.vsmScreenRect(view, twoPages))
  assert.deepEqual([held.level, held.texels], [4, [4, 4, 11, 7]])
  assert.equal(run.vsmPageLevelRect(run.vsmScreenRect(view, page)).level, 4)
})
