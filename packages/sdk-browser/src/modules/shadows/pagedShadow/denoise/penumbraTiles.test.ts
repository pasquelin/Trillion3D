// The tiles the suns' penumbra lists (`penumbraTiles.fixture.ts`): the words the projection's own text writes of them, and the
// tiles its marks list by them, each with the reach its suns' disks are read out to; run in JavaScript (`shaderRun.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST, wallParams } from './denoise.fixture.ts'
import { writeDenoiseParams } from './denoisePass.ts'
import { DENOISE_PARAM_WORDS } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PENUMBRA_REACH, PENUMBRA_REACH_STEPS } from './denoiseWgsl.ts'
import {
  STALE_WORDS,
  firstWord,
  penumbraFlags,
  projectedWords,
  sizeOf,
} from './penumbraTiles.fixture.ts'
import { pagedShadowDenoiseTilesWgsl } from './denoiseTilesWgsl.ts'

/** A pixel of a wall that faces the eye, ten away, of a square view of `size` pixels: its point and its normal. */
const wallPixel = (size: number, x: number, y: number) => ({
  at: [(((x + 0.5) * 2) / size - 1) * 10, (1 - ((y + 0.5) * 2) / size) * 10, -10],
  normal: [0, 0, 1],
})
/** The sine of a sun whose disk is of tangent 0.1. */
const SINE = 0.1 / Math.hypot(1, 0.1)

for (const radius of [4, 12, 20])
  test(`a penumbra of ${radius} pixels lists the tiles it reaches on either side of its shadow’s edge, and no farther`, () => {
    const SIZE = 64
    const words = projectedWords(
      { width: SIZE, height: SIZE, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: x < 24 ? 0 : 1,
        distance: x < 24 ? (radius * 20) / SIZE / 0.1 : -1,
        ...wallPixel(SIZE, x, y),
      }),
    )
    const reach = PENUMBRA_REACH / DENOISE_GROUP
    const flags = penumbraFlags(words, wallParams(SIZE, [0, 0, 0, reach]))
    // The columns of tiles, on either side of the shadow's edge, a pixel of its penumbra lies in: none deeper in the shadow.
    const columns = Math.ceil(radius / DENOISE_GROUP)
    const size = sizeOf(radius)
    assert.deepEqual(
      flags,
      flags.map((_, i) => (i % 8 >= 3 - columns && i % 8 < 3 + columns ? size : 0)),
    )
  })

test('a penumbra crosses the marks’ groups, each of which reads a tile’s words once for all its tiles', () => {
  // 20 x 3 tiles, in three groups across: the ninth, the first of its group, alone has a penumbra, of 20 pixels.
  const words = Array.from({ length: 60 }, (_, i) =>
    i === 28 ? [firstWord(1, [sizeOf(20)]), 20 * PENUMBRA_REACH_STEPS] : [1, 0],
  )
  let reads = 0
  const counted = new Proxy(words, {
    get(of, at) {
      if (typeof at === 'string' && /^\d+$/.test(at)) reads++
      return Reflect.get(of, at)
    },
  })
  const flags = penumbraFlags(counted, { rect: [0, 0, 160, 24] })
  assert.deepEqual(
    flags.flatMap((flag, i) => (flag && i >= 20 && i < 40 ? [i - 20] : [])),
    [5, 6, 7, 8, 9, 10, 11],
  )
  assert.ok(reads <= 3 * 16 * 3, `${reads} for 60 tiles`)
})

test('a sun low over the ground lists the tiles its long penumbra lies in along its light, none beside it', () => {
  // 20 x 20 tiles, one of a penumbra of 30 pixels along the light and 3 across it, the light along the rows of the screen.
  const [across, at] = [20, 10 * 20 + 10]
  const words = Array.from({ length: across * across }, (_, i) =>
    i === at ? [firstWord(1, [sizeOf(3)]), 30 * PENUMBRA_REACH_STEPS] : [1, 0],
  )
  const listed = (suns?: number[][]) =>
    penumbraFlags(words, { rect: [0, 0, across * 8, across * 8], suns }).flatMap((flag, i) =>
      flag ? [[(i % across) - 10, Math.floor(i / across) - 10]] : [],
    )
  const none = [0, 0, 0, 0]
  const along = listed([[1, 0, 0, 0], none, none, none])
  assert.deepEqual(
    along.filter(([, y]) => y === 0).map(([x]) => x),
    [-4, -3, -2, -1, 0, 1, 2, 3, 4],
  )
  assert.ok(
    along.every(([, y]) => Math.abs(y!) <= 1),
    `${along}`,
  )
  assert.ok(listed().length > 2 * along.length, 'a disk of no direction, all about')
})

test('the suns’ directions the marks read are those their shadows run along in the screen', () => {
  const [width, height] = [320, 180]
  // The eye turned a quarter about, at a field of its own each way.
  const view = {
    ...SHADOW_MAP_DEFAULTS_FOR_TEST.view,
    ...{ width, height },
    view: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1],
    projection: [1.2, 0, 0, 0, 0, 2.1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  }
  const direction = [0.3, -0.5, 0.81]
  const into = new Float32Array(DENOISE_PARAM_WORDS)
  writeDenoiseParams(into, view, [0, 0, width, height], 1, 0, 1, [
    { direction: [0, 1, 0] },
    { direction },
  ])
  const times = (m: number[], v: number[]) =>
    [0, 1, 2, 3].map((r) => v.reduce((sum, c, i) => sum + c * m[4 * i + r]!, 0))
  const pixel = (p: number[]) => {
    const [x, y, , w] = times(view.projection, times(view.view, [...p, 1]))
    return [(x! / w! / 2 + 0.5) * width, (0.5 - y! / w! / 2) * height]
  }
  const from = [-8, 0.7, 1.4]
  const [a, b] = [pixel(from), pixel(from.map((c, i) => c + 1e-4 * direction[i]!))]
  const moved = [b[0]! - a[0]!, b[1]! - a[1]!]
  const [x, y, z] = into.subarray(36, 39)
  const said = [x! - a[0]! * z!, y! - a[1]! * z!]
  const cross =
    (moved[0]! * said[1]! - moved[1]! * said[0]!) / Math.hypot(...moved) / Math.hypot(...said)
  assert.ok(Math.abs(cross) < 1e-3, `${said} for ${moved}`)
})

test('a shadow hard at its contact lists no tile, however long its edge', () => {
  const dn = wallParams(64, [0, 0, 0, PENUMBRA_REACH / DENOISE_GROUP])
  // The occluder stands so near that its penumbra is under half a pixel; one of twice the distance lists the tiles by the edge.
  const listed = (radius: number, edge = 20) =>
    penumbraFlags(
      projectedWords(
        { width: 64, height: 64, suns: [{ direction: [0, 0, 1], sine: SINE }] },
        (x, y) => ({
          share: x < edge ? 0 : 1,
          distance: x < edge ? (radius * 20) / 64 / 0.1 : -1,
          ...wallPixel(64, x, y),
        }),
      ),
      dn,
    ).filter((flag) => flag > 0).length
  assert.equal(listed(0.45), 0)
  assert.ok(listed(0.9) > 0)
  // Nor does a view wholly in the shadow, whose penumbras have no light to spread.
  assert.equal(listed(12, 64), 0)
})

const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
const cross = (a: number[], b: number[]) =>
  [0, 1, 2].map((i) => a[(i + 1) % 3]! * b[(i + 2) % 3]! - a[(i + 2) % 3]! * b[(i + 1) % 3]!)
/** The most pixels, of a view of `size`, from the point `at` to the circle of `radius` across the light `l` carried along it onto the
 *  plane of normal `n`, the screen taken as flat around the point. */
function farthestOf(at: number[], n: number[], l: number[], radius: number, size: number) {
  const raw = cross(l, Math.abs(l[0]!) < 0.6 ? [1, 0, 0] : [0, 1, 0])
  const u = raw.map((c) => c / Math.hypot(...raw)),
    v = cross(l, u)
  const pixel = (p: number[]) => [((p[0]! / -p[2]!) * size) / 2, ((p[1]! / -p[2]!) * size) / 2]
  const [x, y] = pixel(at),
    NEARBY = 1e-5
  let most = 0
  for (let a = 0; a < 2 * Math.PI; a += 0.005) {
    const c = u.map((w, i) => w * Math.cos(a) + v[i]! * Math.sin(a))
    const on = c.map((w, i) => at[i]! + NEARBY * (w - (l[i]! * dot(c, n)) / dot(l, n)))
    const [px, py] = pixel(on)
    most = Math.max(most, Math.hypot(px! - x!, py! - y!))
  }
  return (most / NEARBY) * radius
}

test('the reach the projection writes is the farthest a point of the disk’s cone lies in the screen from the receiver, on its plane', () => {
  const SIZE = 64
  const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
  for (const normal of [[0, 0, 1], unit([0, 1, 0.4]), unit([0.7, -0.4, 0.5])])
    // The last one grazes the first plane at 3°.
    for (const direction of [
      [0, 0, 1],
      unit([0.6, 1, 0.3]),
      unit([-0.5, 0.2, 0.9]),
      unit([1, 0.2, 0.054]),
    ]) {
      for (const [x, y] of [
        [32, 32],
        [9, 50],
      ]) {
        const { at } = wallPixel(SIZE, x!, y!)
        const major = farthestOf(at, normal, direction, 0.3, SIZE)
        const [[lit, reach]] = projectedWords(
          { width: 8, height: 8, pixels: SIZE, suns: [{ direction, sine: SINE }] },
          () => ({ share: 0.5, distance: 3, at, normal }),
        ) as [number[]]
        assert.equal(lit! & 15, 1)
        const steps = Math.min(PENUMBRA_REACH, major) * PENUMBRA_REACH_STEPS
        assert.ok(reach! >= steps - 0.01 && reach! < steps + 1.01, `${reach} steps for ${steps}`)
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
      at: [0, 0, -10],
      normal: [0, 0, 1],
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
  const sizes = mask.map(() => new Array<number>(SUNS).fill(0))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = Math.floor(y / DENOISE_GROUP) * across + Math.floor(x / DENOISE_GROUP)
      mask[at]![0]! |= dnBits([x, y])[0]!
      // Facing, ten away, a unit of the wall is W / 20 pixels across, the wider side of the view.
      for (let k = 0; k < SUNS; k++) {
        const pixels = distance(x, y, k) * 0.1 * (W / 20)
        const steps = Math.ceil(pixels * PENUMBRA_REACH_STEPS - 1e-4)
        // The size is told down the view, a pixel of it H / 20 of a unit.
        if (pixels >= 0.5)
          sizes[at]![k] = Math.max(sizes[at]![k]!, sizeOf(distance(x, y, k) * 0.1 * (H / 20)))
        const widest = (mask[at]![1]! >>> (8 * k)) & 255
        if (steps >= PENUMBRA_REACH_STEPS / 2 && steps > widest)
          mask[at]![1]! += (steps - widest) * 256 ** k
      }
    }
  assert.deepEqual(
    words.slice(0, across * down),
    mask.map(([lit, reach], i) => [firstWord(lit!, sizes[i]!), reach]),
  )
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
  const REACH = Math.ceil(0.8 * PENUMBRA_REACH_STEPS)
  assert.deepEqual(words(0, 0), [0, 0])
  const size = sizeOf(0.8)
  assert.deepEqual(words(0, 20), [firstWord(0, [size]), REACH])
  assert.deepEqual(words(0.01, 0), [1, 0])
  assert.deepEqual(words(0.01, 20), [firstWord(1, [size]), REACH])
  assert.deepEqual(words(0.01, 20, 6), [
    firstWord(0b1111, [size, size, size, size]),
    REACH * 0x1010101,
  ])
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
