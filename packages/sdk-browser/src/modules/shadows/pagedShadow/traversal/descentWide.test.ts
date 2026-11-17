// The shadow views' descent sees a box too wide for a test of its pages untested (`traversalWgsl.ts`,
// `pagedShadowBoxPastPageLevel`). Beside `traversalSight.test.ts`, whose sight of a node it narrows, as the
// bound on a test file's lines asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

const descent = pagedShadowDescentWgsl(SUNS_LAYOUT)
const C = wgslConstants(descent)
const axes = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const box = { center: [0, 0, 0], axes, cull: { now: true }, high: [0, 0, 0, 1], low: [0, 0, 0] }

// A box too wide for a test of its pages (`pagedShadowBoxPastPageLevel`) is seen without a page read,
// instance and chunk culls leave it — a cell over a district, a group a car drove away from, read the map's
// stale rect page by page in one thread —: in the main pass its rect under the previous view decides and no
// pyramid is asked; in the post pass its rect under this view, handed to each layer's test. A placement's
// node and a cell of the tree alike.
test('a box too wide for a test of its pages is seen without a page read', () => {
  let pass = C.CUT_MAIN
  let wide = true
  const prev = { prev: true }
  const judged: unknown[][] = []
  const tested: unknown[][] = []
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    descent,
    ['boxSight'],
    {
      ...C,
      cutView: { occlusion: C.OCCLUSION_TWO_PASS, cameraWorld: [0, 0, 0] },
      cutPass: () => pass,
      ...{ pagedShadowRenderPrevShift: () => [0, 0, 0], pagedShadowRenderPrevStill: () => true },
      ...{
        descentMap: () => 3,
        descentMip: () => 2,
        pagedShadowHandleFromId: (id: number) => ({ id }),
      },
      pagedShadowProjectionOf: () => ({ lightKind: 1 }),
      descentHeld: { pd: { lightKind: 1 }, box, growth: 0 },
      pagedShadowDescentBox: () => box,
      ...{ pagedShadowPrevViewHolds: () => true, pagedShadowPrevBoxInView: () => prev },
      pagedShadowBoxPastPageLevel: (cull: unknown, texels: number) => (
        judged.push([cull, texels]),
        wide
      ),
      // Every pyramid hides the box: its width alone shows it.
      pagedShadowHiddenBefore: (...a: unknown[]) => (tested.push(a), true),
      pagedShadowDescentHiddenNow: (...a: unknown[]) => (tested.push(a), !a[5]),
    },
  )
  const sight = (w: number) => run.boxSight([0, 0, 0], [1, 1, 1], w)
  for (const w of [7, C.NO_INDEX]) {
    pass = C.CUT_MAIN
    wide = true
    judged.length = tested.length = 0
    assert.equal(sight(w), C.BOX_SEEN, `${w}: wide, seen`)
    assert.deepEqual(judged, [[prev, 16384 >> 2]], `${w}: its rect under the previous view`)
    assert.deepEqual(tested, [], `${w}: no pyramid asked`)
    wide = false
    assert.equal(sight(w), C.BOX_OCCLUDED, `${w}: narrow, hidden in both layers, held`)
    assert.equal(tested.length, 2, `${w}: both layers asked`)
    pass = C.CUT_POST
    wide = true
    judged.length = tested.length = 0
    assert.equal(sight(w), C.BOX_SEEN, `${w}: post, wide, seen`)
    assert.deepEqual(judged, [[box.cull, 16384 >> 2]], `${w}: its rect under this view`)
    assert.ok(tested.length > 0 && tested.every((a) => a[5] === true), `${w}: told wide`)
    wide = false
    assert.equal(sight(w), C.BOX_CULLED, `${w}: post, narrow, hidden in both layers, gone`)
  }
})

// Each layer's test in the post pass (`pagedShadowDescentHiddenNow`): no page of the layer under the box hides
// it, wide or not; a wide box over one is seen untested; a narrow one asks this frame's pyramid on its
// layer's stale pages.
test('in the post pass a wide box over a page of a layer is seen, over none hidden', () => {
  let pixels = [4, 4, 3, 3]
  let hiddenNow = true
  const asked: unknown[][] = []
  const now = shaderRun<{ pagedShadowDescentHiddenNow(...a: unknown[]): boolean }>(
    descent,
    ['pagedShadowDescentHiddenNow'],
    {
      ...C,
      pagedShadowStalePixels: () => pixels,
      pagedShadowHiddenNow: (...a: unknown[]) => (asked.push(a), hiddenNow),
    },
  )
  const layerTest = (staticLayer: boolean, isWide: boolean) =>
    now.pagedShadowDescentHiddenNow({ id: 3 }, 2, box.cull, 4096, staticLayer, isWide)
  assert.deepEqual([layerTest(true, true), layerTest(false, false)], [true, true], 'no page')
  pixels = [0, 0, 300, 300]
  assert.equal(layerTest(true, true), false, 'wide: seen')
  assert.deepEqual(asked, [], 'no pyramid read')
  assert.equal(layerTest(true, false), true, 'narrow: the pyramid hides it')
  hiddenNow = false
  assert.equal(layerTest(false, false), false, 'narrow: the pyramid shows it')
  assert.deepEqual(
    asked.map((a) => [a[5], a[6]]),
    [
      [C.PAGED_SHADOW_PAGE_STATIC_STALE, true],
      [C.PAGED_SHADOW_PAGE_DYNAMIC_STALE, false],
    ],
  )
})
