// The tiles the suns' penumbra lists (`penumbraTiles.fixture.ts`): the words the projection's own text writes of them, and the
// tiles its marks list by them, each with the bands gathered there; run in JavaScript (`shaderRun.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { PN_REACH } from './penumbraBandsWgsl.ts'
import { drawPenumbra, markPenumbra } from './penumbraRun.fixture.ts'
import { depthAt, wallParams } from './denoise.fixture.ts'
import { BANDS, LIT, STALE_WORDS, projectedWords, sunBits } from './penumbraTiles.fixture.ts'
import { pagedShadowDenoiseTilesWgsl } from './denoiseTilesWgsl.ts'

/** A pixel of a wall that faces the eye, ten away, of a square view of `size` pixels: its point and its normal. */
const wallPixel = (size: number, x: number, y: number) => ({
  at: [(((x + 0.5) * 2) / size - 1) * 10, (1 - ((y + 0.5) * 2) / size) * 10, -10],
  normal: [0, 0, 1],
})
/** The parameters the marks read of a view of `size` pixels, one sun's. */
const markParams = (size: number) => ({
  ...wallParams(size, [0, 0, 0, PN_REACH / DENOISE_GROUP]),
  extra: [1, 1, 1, 0],
})
/** The sine of a sun whose disk is of tangent 0.1. */
const SINE = 0.1 / Math.hypot(1, 0.1)

// The suns' projection writes its tiles' words itself: a share above 0, and the reach of the penumbra of a pixel an occluder
// blocks. A shadow laid into the mask after it (a body's, a ray traced one) lowers shares the words do not tell of.
for (const radius of [4, 12, 20])
  test(`the penumbra of ${radius} pixels leaves every pixel of a tile the marks leave out as it is, a laid shadow’s too`, () => {
    const SIZE = 64
    const occluder = (radius * 20) / SIZE / 0.1
    const dn = {
      ...wallParams(SIZE, [0, 0, 0, PN_REACH / DENOISE_GROUP]),
      extra: [1, 1, 1, 0],
      suns: [[0, 0, 1, 0.1], ...Array.from({ length: 3 }, () => [0, 0, 0, 0])],
    }
    // The projection: a shadow over the first eight columns; a laid one over a block far from it, and across the shadow's edge.
    const projected = (x: number) => (x < 8 ? 0 : 1)
    const laid = (x: number, y: number) =>
      (x >= 40 && x < 60 && y >= 40 && y < 60) || (y < 4 && x < 12) ? 0.25 : 1
    const share = (x: number, y: number) => Math.min(projected(x), laid(x, y))
    const words = projectedWords(
      { width: SIZE, height: SIZE, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: projected(x),
        distance: projected(x) < 1 ? occluder : -1,
        ...wallPixel(SIZE, x, y),
      }),
    )
    const { flags } = markPenumbra(words, dn)
    // Gathered as though every band reached every tile: what a tile left out would have lost.
    const { at } = drawPenumbra({
      dn,
      words: flags.map(() => [0xffff, 0]),
      dnDepth: { load: () => depthAt(10) },
      dnNormals: { load: () => [0, 0, 1, 0] },
      dnSrc: {
        load: ([x, y]: number[], layer: number) => [
          layer ? (projected(x!) < 1 ? occluder : -1) : share(x!, y!),
          0,
          0,
          1,
        ],
      },
    })
    let softened = 0
    // Rows across the laid shadows and clear of them.
    for (const y of [0, 3, 12, 41, 63])
      for (let x = 0; x < SIZE; x++) {
        const tile = Math.floor(y / DENOISE_GROUP) * 8 + Math.floor(x / DENOISE_GROUP)
        const changed = at(x, y) !== share(x, y)
        if (flags[tile]) softened += Number(changed)
        else assert.ok(!changed, `pixel ${x}, ${y} of a tile left out`)
      }
    assert.ok(softened > 0, 'the shadow’s own edge is softened')
    // The columns of tiles from the shadow's to the last a pixel of its penumbra lies in, and no farther.
    const columns = 1 + Math.ceil(radius / DENOISE_GROUP)
    assert.deepEqual(
      flags.map((flag) => flag > 0),
      flags.map((_, i) => i % 8 < columns),
    )
  })

test('a shadow hard at its contact lists no tile, however long its edge', () => {
  // The occluder stands so near that its penumbra is under half a pixel; one of twice the distance lists the tiles by the edge.
  const listed = (radius: number, edge = 20) =>
    markPenumbra(
      projectedWords(
        { width: 64, height: 64, suns: [{ direction: [0, 0, 1], sine: SINE }] },
        (x, y) => ({
          share: x < edge ? 0 : 1,
          distance: x < edge ? (radius * 20) / 64 / 0.1 : -1,
          ...wallPixel(64, x, y),
        }),
      ),
      markParams(64),
    ).listed.length
  assert.equal(listed(0.45), 0)
  assert.ok(listed(0.9) > 0)
  // Nor does a view wholly in the shadow, whose penumbras have no light to spread.
  assert.equal(listed(12, 64), 0)
})

// A penumbra hardly wider than a pixel reached every tile of the window that held a light, and four columns were gathered for one.
test('a tile in full shadow is listed where a penumbra brings it a light, not where one is in the window', () => {
  // The shadow ends inside the seventh column of tiles: its own tile alone holds both, and the next ones a pixel from it.
  const { flags, reduced } = markPenumbra(
    projectedWords(
      { width: 96, height: 96, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: x < 52 ? 0 : 1,
        distance: x < 52 ? 20 / 96 / 0.1 : -1,
        ...wallPixel(96, x, y),
      }),
    ),
    markParams(96),
  )
  const listed = flags.slice(0, 12).flatMap((flag, i) => (flag ? [i] : []))
  assert.deepEqual(listed, [5, 6, 7])
  // Its quads are read no farther than the narrowest reach: a tile more on each side.
  assert.deepEqual([...new Set(reduced.map((tile) => tile % 12))].sort(), [4, 5, 6, 7, 8])
})

test('the tiles whose cells the penumbras read are listed once each, all those within the reach of one, and dispatched', () => {
  // A block of shadow in the view's midst, its penumbra of 14 pixels, and a pixel's far from it.
  const block = (x: number, y: number) => x >= 60 && x < 76 && y >= 64 && y < 72
  const speck = (x: number, y: number) => x === 100 && y === 20
  const size = 128
  const { flags, listed, reduced, args } = markPenumbra(
    projectedWords(
      { width: size, height: size, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: block(x, y) || speck(x, y) ? 0 : 1,
        distance: block(x, y) ? (14 * 20) / size / 0.1 : speck(x, y) ? 20 / size / 0.1 : -1,
        ...wallPixel(size, x, y),
      }),
    ),
    markParams(size),
  )
  assert.equal(new Set(reduced).size, reduced.length)
  const gap = (a: number, b: number) =>
    Math.hypot(
      ...[a % 16, a >> 4].map((v, k) => Math.max(0, 8 * Math.abs(v - [b % 16, b >> 4][k]!) - 7)),
    )
  const within = flags.flatMap((_, tile) =>
    listed.some((from) => gap(from, tile) <= BANDS.pnFlagReach(flags[from]!, 0) + 0.5)
      ? [tile]
      : [],
  )
  assert.deepEqual(
    [...reduced].sort((a, b) => a - b),
    within,
  )
  assert.ok(listed.length > 20 && listed.length < within.length && within.length < 160)
  // The filter's dispatch, then the reduction's, in rows of 1024 groups.
  assert.deepEqual(args, [listed.length, 1, 1, 0, reduced.length, 1, 1, 0])
})

test('a list past a row of the dispatch goes on in the next', () => {
  const size = 320
  const words = Array.from({ length: 1600 }, () => [0xffff, 0])
  const { args, reduced } = markPenumbra(words, markParams(size))
  assert.equal(reduced.length, 1600)
  assert.deepEqual(args, [1024, 2, 1, 0, 1024, 2, 1, 0])
})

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
