// The occlusion pyramid of the shadow pool (`occlusionWgsl.ts`): its build, page by page, and
// its rebuild of the pages drawn since. Split from `../rasterSkips.test.ts` by subject, as the bound
// on a test file's lines asks.

import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'

import { pagedShadowRenderCullWgsl } from '../render/renderCullWgsl.ts'

import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'

import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import {
  pagedShadowBuildPyramidTopWgsl,
  pagedShadowBuildPyramidWgsl,
  pagedShadowSelectPyramidWgsl,
} from './occlusionWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { PAGED_SHADOW_DIRTY_SLICES } from '../../../../lighting/shadows/pagedShadow/constants.ts'

const LAYOUT = SUNS_LAYOUT
const CULL = pagedShadowRenderCullWgsl(LAYOUT)

// The occlusion pyramid of a page, built as shipped (`occlusion/occlusionWgsl.ts`): its 16 tile groups, each thread's 2x2 pool
// texels, then the halvings in workgroup memory — run thread by thread between the barriers —, then
// the top group from level 3 (from level 4 where the tile kernel writes five levels, on a device with five
// storage textures a stage). Every texel of every level is the least depth (reversed Z: the
// farthest) of the pool texels under it, read in the static slice, or in slice 0 for a page whose
// map is redrawn whole.
test('the occlusion pyramid of a page holds the farthest depth under each texel, every level', () => {
  const C = wgslConstants(CULL)
  const page = 130,
    pageXY = [page & 127, page >> 7]
  const rand = mulberry32(11)
  const depth = new Map<string, number>()
  const poolDepth = (x: number, y: number, slice: number) => {
    const key = `${x},${y},${slice}`
    if (!depth.has(key)) depth.set(key, Math.fround(rand()))
    return depth.get(key)!
  }
  const levels = new Map<string, number>()
  const store = (level: number) => ({
    store: (at: number[], layer: number, value: number[]) => {
      assert.equal(layer, 0, 'one layer')
      levels.set(`${level}:${at[0]},${at[1]}`, value[0])
    },
  })
  for (const [tileLevels, viewUncached] of [4, 5].flatMap((n) => [
    [n, false] as const,
    [n, true] as const,
  ])) {
    levels.clear()
    const shared = new Array(256).fill(0)
    const scope = {
      pagedShadow: {
        poolPages: 256,
        poolRowShift: 7,
        poolRowMask: 127,
        staticSlice: 1,
        hzbStaticLayer: 0,
      },
      pagedShadowPoolPageInfo: Array.from({ length: 256 }, () => ({
        flags: viewUncached ? C.PAGED_SHADOW_META_VIEW_UNCACHED : 0,
      })),
      pyramidPages: [page],
      pyramidShared: shared,
      pagedShadowPoolLoad: (t: number[], slice: number) => f32Bits(poolDepth(t[0], t[1], slice)),
      ...Object.fromEntries(
        Array.from({ length: tileLevels }, (_, l) => [`pyramidLevel${l}`, store(l)]),
      ),
    }
    const tile = shaderRun<{
      pagedShadowPyramidTileOf(group: number, lane: number): object
      pagedShadowPyramidGather(texel: number[], slice: number): number[]
      pagedShadowPyramidFirst(t: object, lane: number, layer: number, z: number[]): void
      pagedShadowPyramidHalve(level: number, t: object, lane: number, layer: number): void
    }>(
      pagedShadowBuildPyramidWgsl(LAYOUT, tileLevels),
      [
        'pagedShadowPyramidTileOf',
        'pagedShadowPyramidGather',
        'pagedShadowPyramidFirst',
        'pagedShadowPyramidHalve',
      ],
      scope,
    )
    for (let group = 0; group < 16; group++) {
      const tiles = Array.from({ length: 256 }, (_, lane) =>
        tile.pagedShadowPyramidTileOf(group, lane),
      )
      tiles.forEach((t, lane) => {
        const { texel, slice } = t as { texel: number[]; slice: number }
        tile.pagedShadowPyramidFirst(t, lane, 0, tile.pagedShadowPyramidGather(texel, slice))
      })
      for (let level = 1; level < tileLevels; level++)
        tiles.forEach((t, lane) => tile.pagedShadowPyramidHalve(level, t, lane, 0))
    }
    const top4 = new Array(16).fill(0),
      top5 = new Array(4).fill(0)
    const steps = [
      ...(tileLevels === 4 ? (['pagedShadowPyramidTopFirst'] as const) : []),
      ...(['pagedShadowPyramidTopSecond', 'pagedShadowPyramidTopLast'] as const),
    ]
    const top = shaderRun<{
      pagedShadowPyramidTopFirst(page: number[], local: number[], layer: number): void
      pagedShadowPyramidTopSecond(page: number[], local: number[], layer: number): void
      pagedShadowPyramidTopLast(page: number[], local: number[], layer: number): void
    }>(pagedShadowBuildPyramidTopWgsl(LAYOUT, tileLevels), steps, {
      pyramidTop4: top4,
      pyramidTop5: top5,
      [`pyramidLevel${tileLevels - 1}`]: {
        load: (at: number[]) => [levels.get(`${tileLevels - 1}:${at[0]},${at[1]}`)!],
      },
      ...Object.fromEntries(
        Array.from({ length: 7 - tileLevels }, (_, k) => [
          `pyramidLevel${tileLevels + k}`,
          store(tileLevels + k),
        ]),
      ),
    })
    const locals = Array.from({ length: 16 }, (_, k) => [k & 3, k >> 2])
    for (const step of steps)
      for (const local of locals) top[step as 'pagedShadowPyramidTopLast'](pageXY, local, 0)
    const slice = viewUncached ? 0 : 1
    for (let level = 0; level < 7; level++) {
      const side = 64 >> level,
        span = 2 << level
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          let least = Infinity
          for (let j = 0; j < span; j++)
            for (let i = 0; i < span; i++)
              least = Math.min(
                least,
                poolDepth(pageXY[0] * 128 + x * span + i, pageXY[1] * 128 + y * span + j, slice),
              )
          const at = `${level}:${pageXY[0] * side + x},${pageXY[1] * side + y}`
          assert.equal(levels.get(at), least, `level ${level} texel ${x},${y}`)
        }
    }
    assert.equal(
      levels.size,
      64 * 64 + 32 * 32 + 16 * 16 + 8 * 8 + 4 * 4 + 2 * 2 + 1,
      'no other texel',
    )
  }
})

// The page selection of the pyramid's build:
// each page's raster marks folded into its words and cleared, then a held page whose static layer
// was drawn — or its dynamic layer where its map is redrawn whole — listed, one group of the top
// build each; every held page with the full update.
test('the pyramid rebuilds the pages drawn since its last build, each its 16 tiles and its top', () => {
  const C = wgslConstants(CULL)
  const W = C.PAGED_SHADOW_PAGE_WANTED,
    pages = 6
  const run = (fullUpdate: number, hzbStaticLayer = 0) => {
    const marks = new Array(4 * pages).fill(0)
    // Page 1 static drawn; 2 dynamic drawn in a cached map; 3 dynamic drawn, its map redrawn whole;
    // 4 static drawn but unseen; 5 no map's; 0 held, not drawn.
    marks[pages + 1] = 1
    marks[2] = 1
    marks[3] = 1
    marks[pages + 4] = 1
    marks[pages + 5] = 1
    const info = [
      W,
      W,
      W,
      W | C.PAGED_SHADOW_META_VIEW_UNCACHED,
      W | C.PAGED_SHADOW_META_UNSEEN,
      0,
    ].map((flags) => ({
      flags,
    }))
    const args = [16, 0, 1, 0, 0, 1, 1, 0],
      listed: number[] = []
    const kernel = shaderRun<{ pagedShadowSelectPyramidPages(id: number[]): void }>(
      pagedShadowSelectPyramidWgsl(LAYOUT),
      ['pagedShadowSelectPyramidPages'],
      {
        pagedShadow: { poolPages: pages, hzbStaticLayer },
        pagedShadowRasterMarks: marks,
        pagedShadowPoolPageInfo: info,
        pyramidArgs: args,
        pyramidPages: listed,
        pyramidParams: { fullUpdate },
      },
    )
    for (let p = 0; p < pages; p++) kernel.pagedShadowSelectPyramidPages([p, 0, 0])
    assert.ok(
      marks.every((m) => m === 0),
      'the marks cleared',
    )
    assert.equal(
      info[1].flags & C.PAGED_SHADOW_META_STATIC_DRAWN,
      C.PAGED_SHADOW_META_STATIC_DRAWN,
      'folded',
    )
    return { listed, args }
  }
  assert.deepEqual(run(0), { listed: [1, 3], args: [16, 2, 1, 0, 2, 1, 1, 0] })
  assert.deepEqual(run(1).listed, [0, 1, 2, 3, 4], 'every held page')
  // With a layer for the dynamic casters, a cached map's page drawn dynamically is listed too.
  assert.deepEqual(run(0, 1).listed, [1, 2, 3])
})

// A frame with the occlusion's two culls builds the pyramid twice: between them, over what the first
// raster drew, and after the second raster. The second lists only the pages the second raster drew
// again — a page the first built holds what it built —; without the frame's mark it built every
// page the first did again (the mutant: `PAGED_SHADOW_META_PYRAMID_BUILT` never set or never read).
test('the frame’s later build lists only the pages drawn since its first, each layer as the pyramid reads it', () => {
  const C = wgslConstants(CULL)
  const W = C.PAGED_SHADOW_PAGE_WANTED,
    pages = 6
  // Page 0 static drawn by the first raster; 1 by both; 2 by the second alone; 3 dynamic by both, its
  // map redrawn whole; 4 static by the first, dynamic by the second; 5 cleared, drawn by none.
  const first = { static: [0, 1, 4], dynamic: [3] },
    second = { static: [1, 2], dynamic: [3, 4] }
  const builds = (fullUpdate: number, hzbStaticLayer = 0) => {
    const marks = new Array(PAGED_SHADOW_DIRTY_SLICES * pages).fill(0)
    const info = [
      W,
      W,
      W,
      W | C.PAGED_SHADOW_META_VIEW_UNCACHED,
      W,
      W | C.PAGED_SHADOW_META_STATIC_DRAWN,
    ].map((flags) => ({ flags }))
    const listed: number[] = [],
      init = [16, 0, 1, 0, 0, 1, 1, 0],
      args = [...init]
    const kernel = shaderRun<{ pagedShadowSelectPyramidPages(id: number[]): void }>(
      pagedShadowSelectPyramidWgsl(LAYOUT),
      ['pagedShadowSelectPyramidPages'],
      {
        pagedShadow: { poolPages: pages, hzbStaticLayer },
        ...{ pagedShadowRasterMarks: marks, pagedShadowPoolPageInfo: info, pyramidPages: listed },
        ...{ pyramidArgs: args, pyramidParams: { fullUpdate } },
      },
    )
    const build = (drawn: typeof first) => {
      for (const p of drawn.static) marks[pages + p] = 1
      for (const p of drawn.dynamic) marks[p] = 1
      // Each build lists from the arguments' first words, which the engine copies in before it
      // (`preparePagedShadowPyramid`): its list starts at its first entry.
      init.forEach((word, at) => (args[at] = word))
      listed.length = 0
      for (let p = 0; p < pages; p++) kernel.pagedShadowSelectPyramidPages([p, 0, 0])
      return [...listed]
    }
    return [build(first), build(second)]
  }
  assert.deepEqual(builds(0), [
    [0, 1, 3, 4, 5],
    [1, 2, 3],
  ])
  // With a layer for the dynamic casters, a page drawn dynamically since is built again too.
  assert.deepEqual(builds(0, 1)[1], [1, 2, 3, 4])
  assert.deepEqual(builds(1)[1], [0, 1, 2, 3, 4, 5], 'the full update builds every held page')
})
