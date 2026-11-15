// The shadow mask denoise (`denoisePass.ts`, `denoiseWgsl.ts`): its programs and its passes' count, that it
// opens no pass when off, its filter run in JavaScript on a tiny mask (`shaderRun.fixture.ts`), and what
// its images and tile lists ask of the budget (`denoiseGrowth`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { VSM_DENOISE_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import {
  denoiseTileReach,
  TILE_STAT_WORDS,
  vsmDenoiseMarkWgsl,
  vsmDenoiseTilesWgsl,
} from './denoiseTilesWgsl.ts'
import {
  denoiseGrowth,
  denoisePasses,
  denoiseProjected,
  PENUMBRA_SUN_WORDS,
  writeDenoiseParams,
  type DenoiseHolder,
  type DenoiseKinds,
} from './denoisePass.ts'
import { PN_REACH } from './penumbraWgsl.ts'
import { vsmDenoiseWgsl, DENOISE_PARAM_WORDS, type DenoiseKind } from './denoiseWgsl.ts'
import { NEAR, SHADOW_MAP_DEFAULTS_FOR_TEST, SIZE, depthAt, filterOf } from './denoise.fixture.ts'

const KINDS: Exclude<DenoiseKind, 'penumbra'>[] = [
  'sun',
  'light',
  'r32uint',
  'rg32uint',
  'rgba32uint',
]

test('the pass is labelled vsm.denoise', () => {
  assert.equal(VSM_DENOISE_PASS, 'vsm.denoise')
})

test('every mask has a program with its entry, reading the geometry and the 3x3 neighbourhood skip', () => {
  for (const kind of KINDS) {
    const text = vsmDenoiseWgsl(kind)
    assert.match(text, /fn vsmDenoise\(/, kind)
    assert.match(text, /hi<=0\.0\|\|lo>=1\.0|dnLaneVaries/, kind)
    assert.match(text, /textureLoad\(dnDepth/, kind)
  }
})

test('the denoise has dispatches where on and none where off; the last copies the listed tiles back', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(denoisePasses), [0, 2, 3, 4, 5])
})

test('with the denoise off nothing is opened or encoded', () => {
  const steps = {
    pass: () => assert.fail('a pass was opened'),
  } as never
  const masks = {
    suns: { width: 4, height: 4, depthOrArrayLayers: 1 } as GPUTexture,
    sunsView: {} as GPUTextureView,
    sunCount: 1,
    localFormat: 'r32uint' as const,
  }
  denoiseProjected(
    {} as GPUDevice,
    {},
    steps,
    SHADOW_MAP_DEFAULTS_FOR_TEST.view,
    { suns: 0, locals: 0 },
    masks,
  )
})

test('the pass parameters carry the projection, the rect, the step and the copy flag', () => {
  const into = new Float32Array(DENOISE_PARAM_WORDS)
  const view = SHADOW_MAP_DEFAULTS_FOR_TEST.view
  writeDenoiseParams(into, view, [1, 2, 3, 4], 3, 0)
  assert.deepEqual([...new Int32Array(into.buffer, 0, 4)], [1, 2, 3, 4])
  assert.deepEqual([into[24], into[25], into[26]], [1, 0, 0], 'the first pass reads the mask')
  assert.equal(into[27], 2, 'the reach of 3 passes is 14 pixels: 2 tiles')
  assert.equal(new Int32Array(into.buffer, 112, 1)[0], 1, 'the layers')
  writeDenoiseParams(into, view, [0, 0, 8, 8], 3, 1, 4)
  assert.deepEqual([into[24], into[25], into[26]], [2, 0, 1], 'past the first it reads the scratch')
  assert.equal(new Int32Array(into.buffer, 112, 1)[0], 4)
  writeDenoiseParams(into, view, [0, 0, 8, 8], 3, 3)
  assert.deepEqual([into[24], into[25], into[26]], [0, 1, 0], 'the last copies')
  writeDenoiseParams(into, view, [0, 0, 8, 8], 2, 1)
  assert.deepEqual([into[24], into[25], into[26], into[27]], [2, 0, 1, 1])
  assert.ok(
    into.subarray(32).every((v) => v === 0),
    'no penumbra, no sun',
  )
})

test('the penumbra’s parameters carry its reach, its marks’ tiles, its suns and the layer of their occluders', () => {
  const into = new Float32Array(DENOISE_PARAM_WORDS)
  const suns = new Float32Array(PENUMBRA_SUN_WORDS)
  suns.set([0, 0.6, 0.8, 0.0064], 4)
  writeDenoiseParams(into, SHADOW_MAP_DEFAULTS_FOR_TEST.view, [0, 0, 8, 8], 1, 0, 2, {
    suns,
    occluders: 2,
  })
  assert.deepEqual([into[24], into[25], into[26], into[27]], [PN_REACH, 0, 0, 1])
  assert.deepEqual(
    [...new Int32Array(into.buffer, 112, 2)],
    [2, 2],
    'the layers, then the occluders',
  )
  assert.deepEqual([...into.subarray(36, 40)], [...suns.subarray(4, 8)], 'the second sun')
  writeDenoiseParams(into, SHADOW_MAP_DEFAULTS_FOR_TEST.view, [0, 0, 8, 8], 1, 1, 2, {
    suns,
    occluders: 2,
  })
  assert.deepEqual([into[24], into[25], into[26]], [0, 1, 0], 'the copy')
})

test('the tiles a filter reaches: the sum of its probes in whole tiles', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(denoiseTileReach), [0, 1, 1, 2, 4])
})

test('a pixel whose 3x3 neighbourhood is wholly lit or wholly shadowed is left as it is', () => {
  const lit = filterOf(() => 1)
  const dark = filterOf(() => 0)
  assert.equal(lit.dnSmooth([6, 6], 0)[0], 1)
  assert.equal(dark.dnSmooth([6, 6], 0)[0], 0)
  // Next to a texel of another value it is filtered.
  const next = filterOf((x) => (x === 7 ? 0 : 1))
  assert.ok(next.dnSmooth([6, 6], 0)[0] < 1)
})

test('the grain of a penumbra is averaged, the result staying between 0 and 1', () => {
  const grain = filterOf((x, y) => ((x + y) & 1 ? 1 : 0))
  for (let y = 3; y < 9; y++)
    for (let x = 3; x < 9; x++) {
      const raw = (x + y) & 1 ? 1 : 0
      const out = grain.dnSmooth([x, y], 0)[0]
      assert.ok(out > 0 && out < 1, `${x},${y}: ${out}`)
      assert.ok(Math.abs(out - 0.5) < Math.abs(raw - 0.5), `${x},${y} moved toward the mean`)
    }
})

test('a tap on another surface weighs nothing, a tap on the pixel’s own plane weighs as much as a tap on a flat wall', () => {
  const far = filterOf(
    () => 0,
    (x) => (x < 6 ? 10 : 20),
  )
  const z = far.dnViewZ(depthAt(10))
  const n = [0, 0, 1]
  const d = far.dnPlaneOffset(z, n, [5, 6])
  assert.ok(far.dnGeometryWeight(d, z, n, [4, 6]) > 0.99)
  assert.ok(far.dnGeometryWeight(d, z, n, [6, 6]) < 1e-6)
})

test('a hard edge between two surfaces stays: the other side does not bleed into the pixel', () => {
  // Mask 1 on the near wall, 0 on a far wall, a grained penumbra on none: the pixel at the edge keeps its side.
  const wall = filterOf(
    (x) => (x < 6 ? 1 : 0),
    (x) => (x < 6 ? 10 : 20),
  )
  assert.ok(wall.dnSmooth([5, 6], 0)[0] > 0.999)
  assert.ok(wall.dnSmooth([6, 6], 0)[0] < 0.001)
})

test('a copy pass writes the pixel as it reads it', () => {
  const copy = filterOf(
    (x, y) => ((x + y) & 1 ? 1 : 0),
    () => 10,
    [1, 1, 0, 0],
  )
  assert.equal(copy.dnSmooth([5, 5], 0)[0], 0)
  assert.equal(copy.dnSmooth([5, 6], 0)[0], 1)
})

test('a packed mask’s lanes are filtered alone: a uniform lane stays, a grained lane is averaged', () => {
  // Lane 0 holds a checkerboard of 0 and 15, lane 1 a constant 15, in a 12 × 12 one-word mask.
  const word = (x: number, y: number) => (((x + y) & 1 ? 15 : 0) | (15 << 4)) >>> 0
  const run = shaderRun<{ dnSmoothPacked: (p: number[]) => number[] }>(
    vsmDenoiseWgsl('r32uint'),
    ['dnSmoothPacked'],
    {
      dn: {
        rect: [0, 0, SIZE, SIZE],
        depthMap: [0, NEAR, -1, 0],
        scale: [1, 1, 2 / SIZE, 2 / SIZE],
        row0: [1, 0, 0, 0],
        row1: [0, 1, 0, 0],
        row2: [0, 0, 1, 0],
        phase: [1, 0, 0, 0],
      },
      dnDepth: { load: () => depthAt(10) },
      dnNormals: { load: () => [0, 0, 1, 0] },
      dnSrc: { load: ([x, y]: number[]) => [word(x, y), 0, 0, 1] },
    },
  )
  const out = run.dnSmoothPacked([6, 6])[0]
  assert.equal((out >>> 4) & 15, 15, 'the lit lane is as it was')
  const lane0 = out & 15
  assert.ok(lane0 > 0 && lane0 < 15, `lane 0 averaged: ${lane0}`)
})

test('the interior of a small block is filtered, a region two steps from any change is not', () => {
  const block = filterOf((x, y) => (x >= 2 && x <= 9 && y >= 4 && y <= 7 ? 0 : 1))
  assert.ok(block.dnSmooth([5, 5], 0)[0] > 0, 'a block texel two rows from its edge is filtered')
  const lit = filterOf((x) => (x === 11 ? 0 : 1))
  assert.equal(lit.dnSmooth([4, 6], 0)[0], 1, 'far from the change it stays')
})

// The tile list: a 40 x 24 mask (5 x 3 tiles of 8 x 8), its tiles' stats reduced as the tile pass does (every pixel's
// bits ORed), then each tile's mark read through the window of `reach` tiles.
const markedTiles = (
  value: (x: number, y: number, layer: number) => number,
  layers = 1,
  reach = 1,
) => {
  const [W, H] = [40, 24]
  const dn = {
    rect: [0, 0, W, H],
    phase: [1, 0, 0, reach],
    extra: [layers, 0, 0, 0],
  }
  const bits = shaderRun<{ dnBits: (p: number[]) => number[] }>(
    vsmDenoiseTilesWgsl('sun'),
    ['dnBits'],
    {
      dn,
      dnSrc: { load: ([x, y]: number[], layer: number) => [value(x, y, layer), 0, 0, 1] },
    },
  )
  const stats: number[][] = []
  for (let ty = 0; ty < H / 8; ty++)
    for (let tx = 0; tx < W / 8; tx++) {
      let nz = 0
      let nl = 0
      for (let y = ty * 8; y < ty * 8 + 8; y++)
        for (let x = tx * 8; x < tx * 8 + 8; x++) {
          const b = bits.dnBits([x, y])
          nz |= b[0]
          nl |= b[1]
        }
      stats.push([nz, nl])
    }
  const mark = shaderRun<{ dnWindowMarked: (t: number[], d: number) => boolean }>(
    vsmDenoiseMarkWgsl(),
    ['dnWindowMarked'],
    { dn, dnStats: stats },
  )
  const out: string[] = []
  for (let ty = 0; ty < 3; ty++)
    for (let tx = 0; tx < 5; tx++) if (mark.dnWindowMarked([tx, ty], reach)) out.push(`${tx},${ty}`)
  return out
}

test('a mask wholly 0 or wholly 1 marks no tile', () => {
  assert.deepEqual(
    markedTiles(() => 0),
    [],
  )
  assert.deepEqual(
    markedTiles(() => 1),
    [],
  )
  assert.deepEqual(
    markedTiles((_x, _y, l) => l, 2),
    [],
    'one layer lit, one shadowed, each uniform',
  )
})

test('a penumbra pixel marks its tile and the tiles within the reach', () => {
  // One pixel at 0.5 in the tile (2, 1): that tile and its eight neighbours, with a reach of one tile.
  const near = markedTiles((x, y) => (x === 20 && y === 12 ? 0.5 : 1))
  assert.deepEqual(near.sort(), ['1,0', '1,1', '1,2', '2,0', '2,1', '2,2', '3,0', '3,1', '3,2'])
  // The reach 0 marks the tile alone; a hard edge between 0 and 1 is marked too, as the filter blurs it a little.
  assert.deepEqual(
    markedTiles((x, y) => (x === 20 && y === 12 ? 0.5 : 1), 1, 0),
    ['2,1'],
  )
  assert.deepEqual(
    markedTiles((x) => (x < 20 ? 0 : 1), 1, 0),
    ['2,0', '2,1', '2,2'],
  )
  // A penumbra in the second layer marks too.
  assert.deepEqual(
    markedTiles((x, y, l) => (l === 1 && x === 3 && y === 3 ? 0.5 : 1), 2, 0),
    ['0,0'],
  )
})

test('the suns going from one to three ask their images made again over three layers, at the same size', () => {
  const sun = { width: SIZE, height: SIZE, layers: 1 }
  const held = {
    denoise: { scratch: new Map([['sun', sun]]), tiles: { capacity: 1024 } },
  } as unknown as DenoiseHolder
  const limits = {} as GPUSupportedLimits
  const suns = (sunLayers: number): DenoiseKinds => ({ suns: 'sun', sunLayers, locals: undefined })
  const asked = (sunLayers: number) => denoiseGrowth(held, limits, suns(sunLayers), SIZE, SIZE)
  assert.equal(asked(1), 0, 'one sun, as held')
  // Two images of four bytes a texel (`r32float`), two layers more.
  assert.equal(asked(3), 2 * SIZE * SIZE * 4 * 2)
})

// The masks are made at the size every view shares (`sharedMaskSize`), and each view's filters list the tiles of its own
// rect within them: a view larger than the frame funded lists its tiles too.
test('the tile lists are asked over the mask every view shares, the most tiles a view’s rect lists', () => {
  const LARGE = 264
  const light = { width: LARGE, height: LARGE, layers: 1 }
  const held = {
    denoise: { scratch: new Map([['light', light]]), tiles: { capacity: 1024 } },
  } as unknown as DenoiseHolder
  const kinds: DenoiseKinds = { suns: undefined, sunLayers: 0, locals: 'light' }
  // Its images held at the mask's size: the lists alone grow, from 1024 tiles to 33 × 33.
  const perTile = TILE_STAT_WORDS * 4 + 4 + 4
  assert.equal(
    denoiseGrowth(held, {} as GPUSupportedLimits, kinds, LARGE, LARGE),
    (33 * 33 - 1024) * perTile,
  )
})
