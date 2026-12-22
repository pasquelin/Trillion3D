// The words the projection writes of its tiles for the suns' penumbra (`projectionEntryWgsl.ts`): the light kept and the reach of each
// band, by its own text run in JavaScript (`penumbraTiles.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { PN_REACH } from './penumbraBandsWgsl.ts'
import { wallParams } from './denoise.fixture.ts'
import {
  BANDS,
  LIT,
  SINE,
  STALE_WORDS,
  projectedWords,
  sunBits,
  wallPixel,
} from './penumbraTiles.fixture.ts'
import { pagedShadowDenoiseTilesWgsl } from './denoiseTilesWgsl.ts'

test('the words of a sun past the widest reach are its own: the next sun’s are as they were', () => {
  const words = (radius: number) =>
    projectedWords(
      {
        width: 8,
        height: 8,
        pixels: 64,
        suns: Array.from({ length: 2 }, () => ({ direction: [0, 0, 1], sine: SINE })),
      },
      (x, y, k) => ({
        share: 0,
        distance: ((k ? 6 : radius) * 20) / 64 / 0.1,
        ...wallPixel(64, x, y),
      }),
    )[0]!
  for (const radius of [31, 36, 60, 900]) {
    const [first] = words(radius)
    assert.equal(first! >>> 16, sunBits(6, false), `${radius} pixels`)
    assert.equal(
      (first! >>> BANDS.pnStepAt(3)) & 7,
      7,
      `${radius} pixels, the widest of the widest band`,
    )
  }
})

test('the reach the projection writes is the major axis of the ellipse the filter lays the disk on', () => {
  const SIZE = 64
  const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
  for (const normal of [[0, 0, 1], unit([0, 1, 0.4]), unit([0.7, -0.4, 0.5])])
    for (const direction of [[0, 0, 1], unit([0.6, 1, 0.3]), unit([-0.5, 0.2, 0.9])])
      for (const [x, y] of [
        [32, 32],
        [9, 50],
      ]) {
        const { at } = wallPixel(SIZE, x!, y!)
        const run = shaderRun<{
          pnEllipse: (p: number[], at: number[], n: number[], l: number[], r: number) => number[]
          pnAxes: (e: number[]) => number[]
        }>(pagedShadowPenumbraWgsl(), ['pnEllipse', 'pnAxes'], {
          dn: wallParams(SIZE, [0, 0, 0, 4]),
        })
        const axes = run.pnAxes(run.pnEllipse([x!, y!], at, normal, direction, 0.3))
        const [[bits]] = projectedWords(
          { width: 8, height: 8, pixels: SIZE, suns: [{ direction, sine: SINE }] },
          () => ({ share: 0.5, distance: 3, at, normal }),
        ) as [number[]]
        assert.equal(bits! & 0xffff & LIT, LIT)
        const reach = Math.min(PN_REACH, axes[0]!)
        const size = BANDS.pnSize(axes)
        for (const band of [0, 1, 2, 3]) {
          const step = (bits! >>> BANDS.pnStepAt(band)) & (band < 3 ? 15 : 7)
          // The bands of the size its two axes give, each with the major axis, its step rounded up.
          assert.equal(step > 0, BANDS.pnBandPart(size, band) > 0, `${axes}: band ${band}`)
          if (!step) continue
          const kept = BANDS.pnStepReach(step, band)
          const under = step > 1 ? BANDS.pnStepReach(step - 1, band) : 0
          assert.ok(kept > reach - 1e-3 && under < reach + 1e-3, `${kept} for ${reach}`)
        }
      }
})

test('only the surfaces’ projection writes its tiles’ words: the strands’ and the water’s run over lists of tiles', () => {
  assert.match(pagedShadowSunsEntryWgsl(), /pagedShadowTileStore\(groupId\.xy,groupIndex\)/)
  for (const input of ['strands', 'water'] as const)
    assert.doesNotMatch(pagedShadowSunsEntryWgsl(false, input), /pagedShadowTile|workgroupBarrier/)
})

test('the words the projection writes are its mask’s own, tile for tile and sun for sun: the light kept, the widest penumbra', () => {
  // A view of 37 × 21: 5 × 3 tiles, the last column and row cut. The first sun's edge leans; the second sun is dark but for a
  // corner, and one pixel of a tile it lights keeps a part of its light.
  const [W, H, SUNS] = [37, 21, 2]
  const share = (x: number, y: number, k: number) => {
    if (k === 0) return Math.max(0, Math.min(1, (x - y - 6) / 4))
    if (x === 33 && y === 2) return 0.5
    return x >= 24 && y < 8 ? 1 : 0
  }
  // The occluders' distances grow over the view, the second sun's twice as fast.
  const distance = (x: number, y: number, k: number) =>
    share(x, y, k) < 1 ? (k + 1) * (1 + x / 4 + y / 8) : -1
  const words = projectedWords(
    {
      width: W,
      height: H,
      suns: Array.from({ length: SUNS }, () => ({ direction: [0, 0, 1], sine: SINE })),
    },
    (x, y, k) => ({
      share: share(x, y, k),
      distance: distance(x, y, k),
      ...{ at: [0, 0, -10], normal: [0, 0, 1] },
    }),
  )
  const { dnBits } = shaderRun<{ dnBits: (p: number[]) => number[] }>(
    pagedShadowDenoiseTilesWgsl('sun'),
    ['dnBits'],
    {
      dn: { rect: [0, 0, W, H], extra: [SUNS, 0, 0, 0] },
      dnSrc: { load: ([x, y]: number[], layer: number) => [share(x!, y!, layer), 0, 0, 1] },
    },
  )
  const [across, down] = [5, 3]
  const mask = Array.from({ length: across * down }, () => [0, 0])
  const places = [0, 1, 2, 3].map(BANDS.pnStepAt)
  const steps = (bits: number) => places.map((at, b) => (bits >>> at) & (b < 3 ? 15 : 7))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = Math.floor(y / DENOISE_GROUP) * across + Math.floor(x / DENOISE_GROUP)
      const lit = dnBits([x, y])[0]!
      // Facing, ten away, a unit of the wall is W / 20 pixels across, and H / 20 down.
      for (let k = 0; k < SUNS; k++) {
        const across = distance(x, y, k) * 0.1
        const own = sunBits(across * (W / 20), ((lit >>> k) & 1) > 0, across * (H / 20))
        const held = (mask[at]![0]! >>> (16 * k)) & 0xffff
        const widest = steps(held).map((step, b) => Math.max(step, steps(own)[b]!))
        const bits = widest.reduce(
          (sum, step, b) => sum + step * 2 ** places[b]!,
          (held | own) & LIT,
        )
        mask[at]![0]! += (bits - held) * 65536 ** k
      }
    }
  assert.deepEqual(words.slice(0, across * down), mask)
  assert.ok(new Set(mask.map(String)).size > 4, 'tiles of many kinds')
  assert.ok(
    words.slice(across * down).every((word) => String(word) === String(STALE_WORDS)),
    'no word past the view’s tiles',
  )
})

test('a pixel blocked with no light lost to it, or dark with no occluder, is told as it is; a sun past the penumbra’s is not', () => {
  const words = (share: number, distance: number, suns = 1) =>
    projectedWords(
      {
        width: 8,
        height: 8,
        suns: Array.from({ length: suns }, () => ({ direction: [0, 0, 1], sine: SINE })),
      },
      () => ({ share, distance, at: [0, 0, -10], normal: [0, 0, 1] }),
    )[0]!
  // 20 away, 0.1 of tangent: 2 across of a wall of 20 in 8 pixels, 0.8 of one.
  const [DARK, BOTH] = [sunBits(0.8, false), sunBits(0.8, true)]
  assert.deepEqual(words(0, 0), [0, 0])
  assert.deepEqual(words(0, 20), [DARK, 0])
  assert.deepEqual(words(0.01, 0), [LIT, 0])
  assert.deepEqual(words(0.01, 20), [BOTH, 0])
  assert.deepEqual(words(0.01, 20, 6), [BOTH * 0x10001, BOTH * 0x10001])
})

test('a frame of no penumbra, whose words are a stand-in of one tile, notes none and waits at no barrier', () => {
  assert.deepEqual(
    projectedWords(
      { width: 64, height: 64, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({ share: 0.5, distance: 20, ...wallPixel(64, x, y) }),
      1,
    ),
    [STALE_WORDS],
  )
  const entry = pagedShadowSunsEntryWgsl()
  assert.match(entry, /if\(tiled\)\{\n {3}var reach=vec2f\(0\.0\);/)
  assert.match(entry, /if\(tiled\)\{pagedShadowTileStore\(/)
})
