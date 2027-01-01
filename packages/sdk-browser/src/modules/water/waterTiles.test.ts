// The thin water's passes over its tiles alone (`WaterFrame.tiled`): the water reads the scene where it was lit, so
// every place its bent ray may read holds the scene, whatever its settings; the kernels list the tiles that hold water and
// those beside them, and draw one triangle over the view where a list holds most of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { waterTileKernels } from './passes/waterTileWgsl.ts'
import { waterCopyShader } from './passes/waterPassWgsl.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { WATER_VIEW_VERTEX } from './waterLayout.ts'
import { seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'

/** Both reads of `shot`: through a copy of the scene and with none. */
const both = (shot: Shot) => [seen(shot), seen({ ...shot, tiled: true })] as const

test('the bent ray meets the same place with no copy of the scene, and every place it reads lies in the view', () => {
  const pole = { x: 0, z: -0.3, lean: 0.2, half: 0.05, top: 0.5, deep: 0.05 }
  let most = 0
  for (const thinWaterRefractionReads of [1, 4, 12, 32])
    for (const thinWaterRefractionStride of [1, 6, 40])
      for (const shot of [
        { depth: 0.5, pitch: 45 },
        { depth: 8, pitch: 12, at: [0.02, 0.97] },
        { depth: 8, pitch: 12, at: [0.99, 0.6], lean: 25, turn: 180 },
        { depth: 2, pitch: 20, rough: 0.4 },
        { depth: 1, pitch: 30, pole },
        { depth: 3, pitch: 35, flat: true, lean: 15 },
        { depth: 3, pitch: 35, pyramid: 'none' },
        { depth: 2, pitch: 40, bedFrom: 300 },
      ] as const satisfies readonly Shot[]) {
        const settings = { thinWaterRefractionReads, thinWaterRefractionStride }
        const [copied, tiled] = both({ ...shot, settings }),
          said = JSON.stringify({ ...shot, settings })
        most = Math.max(most, tiled.reads)
        assert.ok(tiled.inView, `a read out of the view: ${said}`)
        assert.equal(tiled.reads, copied.reads, said)
        tiled.got.forEach((c, i) =>
          assert.ok(
            Math.abs(c - copied.got[i]!) < 0.02,
            `${tiled.got}, not ${copied.got}: ${said}`,
          ),
        )
        assert.ok(Math.abs(tiled.path / copied.path - 1) < 1e-3, `${tiled.path}: ${said}`)
        assert.ok(Math.abs(tiled.light - copied.light) < 1e-3, said)
      }
  assert.ok(most > 12, `a way of ${most} reads`)
})

/** The kernels run over a view of `across` by `down` tiles whose water covers the tiles `wet`, two pixels of each: what they list
 *  and the draws they write. `tie` has the water stand as near as the scene. */
function listed(across: number, down: number, wet: readonly (readonly number[])[], tie = false) {
  const size = [across * 8 - 3, down * 8 - 5],
    tiles = across * down
  const water = { tiles: [across, down, ...size], filters: [0, 0, 0, 1] }
  const holds = new Set(wet.map(([x, y]) => `${x},${y}`))
  const waterDepthTexture = {},
    opaqueDepth = {}
  const state = {
    tileMask: new Array<number>(Math.ceil(tiles / 32)).fill(0),
    tileList: new Array<number>(tiles).fill(-1),
    tileGrown: new Array<number>(tiles).fill(-1),
    args: [6, 0, 0, 0, 0],
    tileDispatch: [0, 0, 0],
    tileDraws: new Array<number>(8).fill(0),
  }
  const run = shaderRun<Record<string, (...args: unknown[]) => void>>(
    waterTileKernels(false),
    ['holdsWaterAt', 'tileMarked', 'csWaterList', 'csWaterGrow', 'csWaterDispatch'],
    {
      ...{ water, waterDepthTexture, opaqueDepth },
      ...state,
      textureLoad: (from: object, [x, y]: number[]) =>
        from === opaqueDepth
          ? 0.25
          : holds.has(`${x! >> 3},${y! >> 3}`) && x! % 8 < 2 && y! % 8 === 0
            ? tie
              ? 0.25
              : 0.5
            : 0,
    },
  )
  const held = run.holdsWaterAt as unknown as (at: number[], scene: number) => boolean
  // The mark's kernel as its lanes run it: a tile's bit where a pixel of it holds water.
  for (let y = 0; y < size[1]!; y++)
    for (let x = 0; x < size[0]!; x++)
      if (held([x, y], 0.25)) {
        const at = (y >> 3) * across + (x >> 3)
        state.tileMask[at >> 5] = (state.tileMask[at >> 5]! | (1 << (at & 31))) >>> 0
      }
  for (let gy = 0; gy < Math.ceil(down / 8); gy++)
    for (let gx = 0; gx < Math.ceil(across / 8); gx++)
      for (let lane = 0; lane < 64; lane++) {
        run.csWaterList!([gx, gy, 0], lane)
        run.csWaterGrow!([gx * 8 + (lane & 7), gy * 8 + (lane >> 3), 0])
      }
  run.csWaterDispatch!()
  const places = (list: number[]) =>
    list.filter((tile) => tile >= 0).map((tile) => `${tile & 0xffff},${tile >>> 16}`)
  return { list: places(state.tileList), grown: places(state.tileGrown), draws: state.tileDraws }
}

test('the tiles that hold water are listed once, and the grown list holds them with every tile beside', () => {
  for (const tie of [false, true]) {
    const wet = [
      [0, 0],
      [9, 4],
      [10, 4],
      [11, 9],
    ]
    const { list, grown, draws } = listed(12, 10, wet, tie)
    assert.deepEqual(list.toSorted(), wet.map(String).toSorted())
    const want = new Set<string>()
    for (const [x, y] of wet)
      for (const i of [-1, 0, 1])
        for (const j of [-1, 0, 1]) {
          const [tx, ty] = [x! + i, y! + j]
          if (tx >= 0 && ty >= 0 && tx < 12 && ty < 10) want.add(`${tx},${ty}`)
        }
    assert.deepEqual(grown.toSorted(), [...want].toSorted())
    assert.deepEqual(draws, [6, 4, 0, 0, 6, want.size, 0, 0])
  }
})

test('past three quarters of the view, a pass draws one triangle over it; under, its tiles; none without water', () => {
  const wet = (count: number) => Array.from({ length: count }, (_, i) => [i % 10, (i / 10) | 0])
  assert.deepEqual(listed(10, 8, wet(60)).draws.slice(0, 4), [6, 60, 0, 0])
  assert.deepEqual(listed(10, 8, wet(61)).draws.slice(0, 4), [3, 1, WATER_VIEW_VERTEX, 0])
  assert.deepEqual(listed(10, 8, []).draws, [6, 0, 0, 0, 6, 0, 0, 0])
})

test('the vertices past a tile lay one triangle over the whole view, a tile its own pixels', () => {
  const { waterTileVertex } = shaderRun<{ waterTileVertex: (v: number, i: number) => number[] }>(
    waterCopyShader(),
    ['waterTileVertex'],
    { water: { tiles: [4, 4, 32, 32] }, waterTiles: [2 | (1 << 16)] },
  )
  const xy = (v: number) => waterTileVertex(v, 0).slice(0, 2)
  assert.deepEqual([6, 7, 8].map(xy), [
    [-1, 1],
    [3, 1],
    [-1, -3],
  ])
  assert.deepEqual(
    [xy(0), xy(4)],
    [
      [0, 0.5],
      [0.5, 0],
    ],
  )
})

test('away from the listed tiles, a water pixel the scene hides is told by the scene its shading reads', () => {
  const hidden = (raw: number, scene: number) =>
    shaderRun<{ waterHidden: (position: number[]) => boolean }>(
      WATER_COMMON_WGSL,
      ['waterHidden'],
      { water: { filters: [0, 0, 0, raw] }, waterDepth: {}, textureLoad: () => [scene, 0, 0, 0] },
    ).waterHidden([3.5, 4.5, 0.5, 1])
  // The greater depth is the nearer; as near, the water is drawn.
  assert.deepEqual(
    [0.6, 0.5, 0.4].map((scene) => hidden(1, scene)),
    [true, false, false],
  )
  assert.equal(hidden(0, 0.6), false, 'over a copy the depth test tells it')
})
