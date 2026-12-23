// The part of a sun's disk its map hides (`traceDiskWgsl.ts`), its shipped WGSL run in JavaScript over a sun's map of sheets held
// above a flat receiver, against the exact integral of the disk: an edge, a slit of light of 1 to 7 pixels between two occluders of
// different heights, the seam where two meet, thin posts, and an oblique receiver that never shadows itself. Pixels are two texels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { pagedShadowLayout } from '../layout.ts'
import { PAGED_SHADOW_DISK_STILL } from './traceDiskWgsl.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const CODE = pagedShadowSunsProjectionWgsl(LAYOUT, 'gbuffer', false, true)
const K = wgslConstants(CODE)
const TEXELS = K.PAGED_SHADOW_LEVEL0_TEXELS
const MAPPED = (K.PAGED_SHADOW_ENTRY_MAPPED_BIT | K.PAGED_SHADOW_ENTRY_DRAWABLE_BIT) >>> 0
/** World = map UV and depth, a depth unit a hundredth of a unit along the light (`traceFiltered.test.ts`). */
const IDENTITY = Array.from(IDENTITY_MATRIX4)
const DEPTH = 0.01
const record = {
  shiftedToMapUv: new Mat(IDENTITY),
  planesToMapUv: new Mat(IDENTITY),
  lightViewToClip: new Mat(IDENTITY.map((v, i) => (i === 10 ? -DEPTH : v))),
  finestMip: 0,
}
const TANGENT = 0.1
const PIXEL = 2
/** The receiver's depth, and how far above it an occluder stands whose penumbra is `reach` pixels wide each side. */
const GROUND = 0.5
const above = (reach: number) => (reach * PIXEL) / TEXELS / TANGENT

/** An occluder: its penumbra's half width in pixels, and where it lies. */
interface Sheet {
  reach: number
  covers: (x: number, y: number) => boolean
}
type Result = { shadowFactor: number; occluderDistance: number }
type Read = (...args: unknown[]) => Result

/** The sun's reads over `sheets`, the map storing the one nearest the sun at each texel, the ground of depth `ground` under them. */
function mapOf(sheets: Sheet[], slope = [0, 0], absent: (page: number[]) => boolean = () => false) {
  const plane = (x: number, y: number) =>
    GROUND + (slope[0]! * x * PIXEL + slope[1]! * y * PIXEL) / TEXELS
  const depth = (x: number, y: number) => {
    let reach = 0
    for (const s of sheets) if (s.reach > reach && s.covers(x, y)) reach = s.reach
    return plane(x, y) + above(reach) * DEPTH
  }
  let texels = 0
  const run = shaderRun<{ pagedShadowSunDisk: Read; pagedShadowSunFiltered: Read }>(
    CODE,
    ['pagedShadowSunDisk', 'pagedShadowSunFiltered'],
    {
      ...K,
      pagedShadow: { poolRowShift: LAYOUT.poolRowShift },
      pagedShadowEdgeBoundsLoad: () => 0,
      pagedShadowProjectionData: [record],
      pagedShadowTableEntryOf: (_h: unknown, _mip: number, key: number[]) => key,
      pagedShadowTableWord: (key: number[]) =>
        absent(key) ? 0 : (MAPPED | (key[1]! << 10) | key[0]!) >>> 0,
      pagedShadowPoolLoad: ([x, y]: number[]) => {
        texels++
        return f32Bits(depth((x! + 0.5) / PIXEL, (y! + 0.5) / PIXEL))
      },
      pagedShadowDepthGradientUv: () => slope,
    },
  )
  const map = { handle: { id: 0 }, level: { id: 1 }, pInMap: [0, 0, 0] }
  const at = (x: number, y: number) => [
    (x * PIXEL) / TEXELS,
    (y * PIXEL) / TEXELS,
    Math.fround(plane(x, y)),
  ]
  const farthest = above(sheets.reduce((most, s) => Math.max(most, s.reach), 1))
  return {
    /** The texels of the pool read so far. */
    texels: () => texels,
    /** The disk's read at the pixel point (x, y), its half lines turned and slid by `noise`, in a tile of `reach` pixels at least; with
     *  `held`, its ellipse held to a share of that reach along an axis, an angle of the map. */
    disk: (
      x: number,
      y: number,
      noise: readonly number[] = PAGED_SHADOW_DISK_STILL,
      reach = 0,
      held?: readonly [share: number, axis: number],
    ) =>
      run.pagedShadowSunDisk(map, at(x, y), [0, 0, 1], {
        farthest: Math.max(farthest, above(reach)),
        tangent: TANGENT,
        noise,
        axis: held ? [Math.cos(held[1]), Math.sin(held[1]), 0] : [0, 0, 0],
        held: held ? [held[0], 1] : [1, 1],
      }),
    filtered: (x: number, y: number) =>
      run.pagedShadowSunFiltered(map, at(x, y), [0, 0, 1], true).shadowFactor,
  }
}

/** The disk's points, an equal share each: what `sheets` hide of them is the exact shadow. */
const DISK = Array.from({ length: 4000 }, (_, i) => {
  const [r, a] = [Math.sqrt((i + 0.5) / 4000), i * Math.PI * (3 - Math.sqrt(5))]
  return [r * Math.cos(a), r * Math.sin(a)] as const
})
const exact = (sheets: Sheet[], x: number, y: number) =>
  DISK.filter(([a, b]) => !sheets.some((s) => s.covers(x + a * s.reach, y + b * s.reach))).length /
  DISK.length

/** Eight images' noise, as the additive sequences the blue noise follows in time. */
const NOISES = Array.from({ length: 8 }, (_, f) => [
  (0.21 + f * 0.6180339887) % 1,
  (0.47 + f * 0.7548776662) % 1,
])
/** The mean error, of 255, over the pixels of a row from `from` to `to`: of one image, of eight averaged, of the filtered read. */
function errors(sheets: Sheet[], from: number, to: number) {
  const map = mapOf(sheets)
  const sum = { one: 0, eight: 0, filtered: 0 }
  for (let i = from; i < to; i++) {
    const [x, y] = [i + 0.37, 128.2 + ((i * 7) % 5)]
    const truth = exact(sheets, x, y)
    const shares = NOISES.map((n) => map.disk(x, y, n).shadowFactor)
    const mean = shares.reduce((a, b) => a + b) / shares.length
    sum.one += shares.reduce((a, b) => a + Math.abs(b - truth), 0) / shares.length
    sum.eight += Math.abs(mean - truth)
    sum.filtered += Math.abs(map.filtered(x, y) - truth)
  }
  const level = (v: number) => (255 * v) / (to - from)
  return { one: level(sum.one), eight: level(sum.eight), filtered: level(sum.filtered) }
}
const left = (edge: number) => (x: number) => x < edge
const between = (a: number, b: number) => (x: number) => x >= a && x < b
const within = (sheets: Sheet[], from: number, to: number, one: number, eight: number) => {
  const e = errors(sheets, from, to)
  const said = JSON.stringify(e)
  assert.ok(e.one < one, `one image: ${said}`)
  assert.ok(e.eight < eight, `eight averaged: ${said}`)
  assert.ok(e.one < e.filtered, `nearer than the filtered read: ${said}`)
}

test('an edge is as soft as its occluder is far, from one pixel to thirty', () => {
  for (const reach of [2, 6, 12, 30])
    within([{ reach, covers: left(128) }], 128 - reach, 128 + reach, 8, 3.5)
})

test('the light in a slit of 1 to 7 pixels between two occluders of different heights is the disk’s', () => {
  for (const [near, far] of [
    [2, 20],
    [8, 24],
  ])
    for (let gap = 1; gap <= 7; gap++)
      within(
        [
          { reach: near!, covers: left(128) },
          { reach: far!, covers: between(128 + gap, 400) },
        ],
        120,
        138 + gap,
        11,
        5,
      )
})

test('the seam where two occluders of different heights meet keeps both penumbras, on either side', () => {
  for (const [near, far] of [
    [3, 30],
    [30, 3],
  ])
    within(
      [
        { reach: near!, covers: left(128) },
        { reach: far!, covers: between(128, 144) },
      ],
      118,
      160,
      10,
      5,
    )
})

test('a thin post far over the ground leaves a faint wide shadow, not a line', () => {
  for (const width of [1, 2, 3])
    within([{ reach: 12, covers: between(128.3, 128.3 + width) }], 116, 142, 12, 4)
})

// Half lines laid on the map's axes meet a post along one of them by pairs, or miss it by pairs: the still ones lie between.
test('where nothing averages the images, a thin post leaves its faint shadow from the first one', () => {
  for (const reach of [4, 12]) {
    const sheets = [{ reach, covers: between(128.3, 129.3) }]
    const map = mapOf(sheets)
    let sum = 0
    const [count, step] = [4 * (reach + 2), 0.53]
    for (let i = 0; i < count; i++) {
      const [x, y] = [128.8 + (i - count / 2) * step, 128.2 + ((i * 7) % 5) * 0.37]
      sum += Math.abs(map.disk(x, y).shadowFactor - exact(sheets, x, y))
    }
    assert.ok((255 * sum) / count < 7, `${reach} pixels: ${(255 * sum) / count}`)
  }
})

test('a receiver wholly lit or wholly hidden is told by the first round of texels, one in the penumbra by them all', () => {
  const at = (x: number) => {
    const map = mapOf([{ reach: 12, covers: left(128) }])
    const { shadowFactor } = map.disk(x, 128)
    return [shadowFactor, map.texels()]
  }
  assert.deepEqual(at(145), [1, 32])
  assert.deepEqual(at(108), [0, 32])
  const [share, texels] = at(128)
  assert.ok(share! > 0.3 && share! < 0.7, `${share}`)
  assert.equal(texels, 56)
  // Every second texel hidden by chance is no wholly hidden receiver: light through a grid of holes is read to the end.
  const grid = mapOf([
    { reach: 12, covers: (x, y) => Math.floor(x) % 3 > 0 || Math.floor(y) % 3 > 0 },
  ])
  assert.ok(grid.disk(128, 128).shadowFactor > 0)
  assert.equal(grid.texels(), 56)
})

// A tile's flag is the reach of its widest penumbra: what stands low in it is read at its own scale all the same.
test('a small occluder low over the receiver keeps its shadow whatever the reach of its tile', () => {
  const at = [128.2, 128.3] as const
  const occluders = [0.5, 1, 2, 4, 8].flatMap(
    (size) =>
      [
        [
          `a disc of radius ${size}`,
          size,
          (x: number, y: number) => Math.hypot(x - at[0], y - at[1]) < size,
        ],
        [`a band ${size} wide`, size, (x: number) => Math.abs(x - at[0]) < size / 2],
      ] as const,
  )
  for (const [name, size, covers] of occluders)
    for (const own of [0.3, 1, 2, 4, 8]) {
      const sheets = [{ reach: own, covers }]
      const map = mapOf(sheets)
      const points = [0, 0.4, 0.8, 1.1].map((k) => at[0] + k * (own + size) + 0.05)
      const truth = points.map((x) => exact(sheets, x, at[1]))
      for (const reach of [1, 2, 4, 8, 16, 32]) {
        if (reach < own) continue
        let [still, averaged] = [0, 0]
        points.forEach((x, i) => {
          const read = (noise?: readonly number[]) => map.disk(x, at[1], noise, reach).shadowFactor
          still += Math.abs(read() - truth[i]!) / points.length
          const mean = NOISES.reduce((sum, n) => sum + read(n), 0) / NOISES.length
          averaged += Math.abs(mean - truth[i]!) / points.length
        })
        const said = `${name}, its penumbra ${own}, in a tile of ${reach}: ${still} still, ${averaged} averaged`
        // The narrowest, a disc a texel of the map in radius, is no more than that texel's square.
        assert.ok(still < 0.2 && averaged < 0.2, said)
      }
    }
})

test('the edge of a shadow at its contact is as sharp in a tile of a wide penumbra as in one of none', () => {
  const map = mapOf([{ reach: 0.3, covers: left(128) }])
  for (const reach of [1, 2, 8, 32]) {
    const share = (x: number) =>
      NOISES.reduce((sum, n) => sum + map.disk(x, 128.2, n, reach).shadowFactor, 0) / NOISES.length
    assert.ok(share(127.2) < 0.02, `${reach}: ${share(127.2)} in the shadow`)
    assert.ok(share(128.8) > 0.98, `${reach}: ${share(128.8)} past it`)
  }
})

test('a texel of no page is neither light nor shadow: the share is of the disk the map holds', () => {
  // A page is 64 pixels: those from 128 on are absent. The occluder covers half of what is left of the disk as of the whole one.
  const absent = ([x]: number[]) => x! >= 2
  const sheets = [{ reach: 12, covers: (_x: number, y: number) => y < 128 }]
  const mean = (map: ReturnType<typeof mapOf>) =>
    NOISES.reduce((sum, n) => sum + map.disk(127, 128, n).shadowFactor, 0) / NOISES.length
  const [whole, cut] = [mean(mapOf(sheets)), mean(mapOf(sheets, [0, 0], absent))]
  assert.ok(Math.abs(cut - whole) < 0.05, `${cut} for ${whole}`)
  const dark = mapOf([{ reach: 12, covers: () => true }], [0, 0], absent)
  assert.equal(dark.disk(127, 128).shadowFactor, 0)
  assert.equal(mapOf([], [0, 0], () => true).disk(128, 128).shadowFactor, 1)
})

/** The mean of the images' reads at the pixel point (x, y) of `map`, in a tile of a penumbra of `reach` pixels. */
const averaged = (map: ReturnType<typeof mapOf>, x: number, y: number, reach: number) =>
  NOISES.reduce((sum, n) => sum + map.disk(x, y, n, reach).shadowFactor, 0) / NOISES.length

test('a page absent past the penumbra of a low occluder darkens none of it, however wide the penumbra of its tile', () => {
  // The pages from 128 on are absent, 2 to 16 pixels past the edge on its lit side; the occluder's own penumbra is one pixel.
  const absent = ([x]: number[]) => x! >= 2
  for (const past of [2, 4, 8, 16]) {
    const edge = 128 - past
    for (const sheets of [
      [{ reach: 1, covers: left(edge) }],
      [
        { reach: 1, covers: left(edge) },
        { reach: 20, covers: left(edge - 30) },
      ],
    ]) {
      const [whole, cut] = [mapOf(sheets), mapOf(sheets, [0, 0], absent)]
      for (const x of [edge - 0.5, edge, edge + 0.5]) {
        const [held, all] = [averaged(cut, x, 100, 32), averaged(whole, x, 100, 32)]
        assert.ok(Math.abs(held - all) < 0.03, `${past} past, ${x - edge}: ${held} for ${all}`)
      }
    }
  }
})

test('a few texels at the rim of a disk whose other pages are absent hide no more than a part of it', () => {
  // The receiver's own page is absent, and all but the one from 128 on, 24 pixels away.
  const map = mapOf([{ reach: 32, covers: () => true }], [0, 0], ([x]) => x! < 2)
  for (const noise of NOISES) {
    const { shadowFactor } = map.disk(104, 100, noise, 32)
    assert.ok(shadowFactor > 0.5, `${shadowFactor}`)
  }
})

test('a narrow occluder low in the tile of a wide penumbra is met by the first round of texels', () => {
  for (const [size, own, at] of [
    [1.5, 2, 7 / 8],
    [1, 1.5, 7 / 8],
  ] as const) {
    const sheets = [
      { reach: own, covers: (x: number, y: number) => Math.hypot(x - 128.2, y - 128.3) < size },
    ]
    const x = 128.2 + at * own
    const [read, truth] = [averaged(mapOf(sheets), x, 128.3, 32), exact(sheets, x, 128.3)]
    assert.ok(Math.abs(read - truth) < 0.13, `${size}, own ${own}: ${read} for ${truth}`)
  }
})

test('a disk held along one axis, a low sun’s, keeps each occluder’s own width across it, and a low occluder’s circle', () => {
  const REACH = 32
  for (const share of [0.5, 0.2, 0.06])
    for (const axis of [0, 1.1])
      for (const own of [2, 6, 20])
        for (const facing of [axis, axis + Math.PI / 2, axis + 0.7]) {
          const [cos, sin] = [Math.cos(facing), Math.sin(facing)]
          const covers = (x: number, y: number) => (x - 128) * cos + (y - 128) * sin < 0
          const map = mapOf([{ reach: own, covers }])
          const [long, wide] = [Math.min(own, share * REACH), own]
          const [a, b] = [Math.cos(axis), Math.sin(axis)]
          const width = Math.hypot(long * (a * cos + b * sin), wide * (b * cos - a * sin))
          let off = 0
          for (const t of [-0.8, -0.4, 0, 0.4, 0.8]) {
            const [x, y] = [128 + t * width * cos, 128 + t * width * sin]
            const truth =
              DISK.filter(
                ([p, q]) =>
                  !covers(x + p * long * a - q * wide * b, y + p * long * b + q * wide * a),
              ).length / DISK.length
            const read =
              NOISES.reduce(
                (sum, n) => sum + map.disk(x, y, n, REACH, [share, axis]).shadowFactor,
                0,
              ) / NOISES.length
            off += Math.abs(read - truth) / 5
          }
          assert.ok(off < 0.06, `${share} along ${axis}, own ${own}, edge ${facing}: ${off}`)
        }
})

test('an oblique receiver never shadows itself, whatever the half lines’ turn', () => {
  // The steepest plane a sun's read carries: 87° from facing it.
  for (const slope of [
    [0.2, 0],
    [-0.11, 0.17],
  ]) {
    const map = mapOf([], slope)
    for (const noise of NOISES)
      for (let i = 0; i < 40; i++)
        assert.equal(map.disk(120 + i * 0.37, 131 + i * 0.21, noise).shadowFactor, 1)
  }
})

test('a receiver wholly under an occluder is dark, and told its distance', () => {
  const { shadowFactor, occluderDistance } = mapOf([{ reach: 6, covers: () => true }]).disk(
    128,
    128,
  )
  assert.equal(shadowFactor, 0)
  assert.ok(Math.abs(occluderDistance / above(6) - 1) < 1e-2, `${occluderDistance}`)
})
