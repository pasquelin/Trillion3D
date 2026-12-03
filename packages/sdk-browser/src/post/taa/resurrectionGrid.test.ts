// A history resurrected on the analysis grid of 2×2 (`analysisGridWgsl.ts`): the words a texel's
// update applies always measure the history it takes. The analysis resurrects only a quad whose
// four texels restart alike (`quadRestartsAlike`), so the update sends each texel of a resurrected
// quad to the frame it is resurrected from; and the update blends the grid's words bilinearly only
// among grid texels all resurrected or none (`analysisAt`). Both run in JavaScript from the shipped
// text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'

type Words = number[]

/** The analysis's `quadRestartsAlike` over a render image `render` texels a side, the gather of the
 *  quad's reprojection words (left bottom, right bottom, right top, left top) `gathered`. */
function restartsAlike(render: number) {
  const gathered = { words: [0, 0, 0, 0] as Words }
  const { quadRestartsAlike } = shaderRun<{ quadRestartsAlike: (q: number[]) => boolean }>(
    rejectShadingShader('rgba8unorm'),
    ['quadRestartsAlike'],
    {
      view: {
        render: [render, render, 1 / render, 1 / render],
        analysisGrid: [8, 8, 1 / 8, 1 / 8],
      },
      reprojected: {},
      nearestSampler: {},
      textureGather: () => [...gathered.words],
    },
  )
  return (q: number[], words: Words) => {
    gathered.words = words
    return quadRestartsAlike(q)
  }
}

test('the analysis resurrects a quad of the grid of 2×2 only where its four texels restart alike, all or none', () => {
  const alike = restartsAlike(8)
  const { offScreen, disoccluded, restarts, animated, filled } = REPROJECT_BITS
  // Each texel restarting or not, every one of the sixteen quads: a texel animated or hole-filled
  // alone does not restart.
  for (const restart of [disoccluded, offScreen, restarts]) {
    for (let mask = 0; mask < 16; mask++) {
      const words = [0, 1, 2, 3].map((k) => ((mask >> k) & 1 ? restart : animated | filled))
      assert.equal(
        alike([1, 1], words),
        mask === 0 || mask === 15,
        `texels restarting ${mask.toString(2).padStart(4, '0')} by bit ${restart}`,
      )
    }
  }
})

test('a quad past the odd edge of the image reads its texels inside it, which restart alike', () => {
  // A 7 × 7 image: the quad (3, 3) holds the texel (6, 6) alone, the gather's other three past the
  // edge, which the analysis takes as that texel (`heldQuad`).
  const alike = restartsAlike(7)
  const { disoccluded } = REPROJECT_BITS
  assert.equal(alike([3, 3], [0, 0, 0, disoccluded]), true, 'its one texel restarts')
  assert.equal(alike([3, 3], [disoccluded, disoccluded, disoccluded, 0]), true, 'it does not')
  assert.equal(alike([1, 1], [0, 0, 0, disoccluded]), false, 'inside the image, apart')
})

/** The grid the update reads: `GRID` texels a side, each a rejection word's four channels (blend,
 *  lift, the validity's drop, bits over 255) — the history's analysis for 8 × 8 render texels. */
const GRID = 4
const RESURRECTED = REJECTION_BITS.resurrected / 255
const REJECTED = REJECTION_BITS.rejected / 255

/** The update's `analysisAt` over the grid `cells(x, y)`: the textures read as the device reads
 *  them — a load, a bilinear tap clamped to the edge, a gather of four in its order — on an image
 *  whose grid is `image` texels a side, the textures' `size`. A tap whose place falls on a texel's
 *  edge takes the footprint from that texel, or from the one before where `lower`: a device may do
 *  either. */
function analysisOf(
  cells: (x: number, y: number) => Words,
  { image = GRID, lower = false, size = GRID } = {},
) {
  const grid = { cells }
  const held = (v: number) => Math.min(Math.max(v, 0), size - 1)
  const texel = (x: number, y: number) => grid.cells(held(x), held(y))
  /** The first texel of the footprint along an axis, at `uv`, and the weight of the second. */
  const footprint = (uv: number) => {
    const x = uv * size - 0.5
    const x0 = lower && Number.isInteger(x) ? x - 1 : Math.floor(x)
    return [x0, x - x0]
  }
  const { analysisAt } = shaderRun<{ analysisAt: (c: number[]) => Words }>(
    taaResolveShader(),
    ['analysisAt'],
    {
      view: {
        shadingStep: [2, 0.5, image, image],
        shadingGrid: [size, size, 1 / size, 1 / size],
      },
      rejection: {},
      historySampler: {},
      textureLoad: (_: unknown, c: number[]) => [...texel(c[0], c[1])],
      textureSampleLevel: (_: unknown, __: unknown, uv: number[]) => {
        const [[x0, fx], [y0, fy]] = [footprint(uv[0]), footprint(uv[1])]
        return [0, 1, 2, 3].map(
          (k) =>
            texel(x0, y0)[k] * (1 - fx) * (1 - fy) +
            texel(x0 + 1, y0)[k] * fx * (1 - fy) +
            texel(x0, y0 + 1)[k] * (1 - fx) * fy +
            texel(x0 + 1, y0 + 1)[k] * fx * fy,
        )
      },
      textureGather: (component: number, _: unknown, __: unknown, uv: number[]) => {
        const [[x0], [y0]] = [footprint(uv[0]), footprint(uv[1])]
        return [
          texel(x0, y0 + 1)[component],
          texel(x0 + 1, y0 + 1)[component],
          texel(x0 + 1, y0)[component],
          texel(x0, y0)[component],
        ]
      },
    },
  )
  return analysisAt
}

/** The bilinear tap the update made before, the bits the grid texel's: what a grid all resurrected
 *  or none gives. */
const bilinearOf = (cells: (x: number, y: number) => Words, c: number[]) => {
  const place = c.map((v) => Math.min(Math.max((v + 0.5) / 2, 0.5), GRID - 0.5) - 0.5)
  const [x0, y0] = place.map(Math.floor)
  const [fx, fy] = [place[0] - x0, place[1] - y0]
  const at = (x: number, y: number) => cells(Math.min(x, GRID - 1), Math.min(y, GRID - 1))
  const rgb = [0, 1, 2].map(
    (k) =>
      at(x0, y0)[k] * (1 - fx) * (1 - fy) +
      at(x0 + 1, y0)[k] * fx * (1 - fy) +
      at(x0, y0 + 1)[k] * (1 - fx) * fy +
      at(x0 + 1, y0 + 1)[k] * fx * fy,
  )
  return [...rgb, cells(c[0] >> 1, c[1] >> 1)[3]]
}

const close = (actual: Words, expected: Words, what: string) =>
  assert.deepEqual(
    actual.map((v) => +v.toFixed(6)),
    expected.map((v) => +v.toFixed(6)),
    what,
  )

test('where no grid texel is resurrected the update reads the grid as it did, bilinear, the bits its own', () => {
  // A settled image: words that vary over the grid, some rejected, none resurrected.
  const cells = (x: number, y: number) => [x / 4, y / 4, (x + y) / 8, (x + y) % 2 ? REJECTED : 0]
  const analysisAt = analysisOf(cells)
  for (let y = 0; y < 2 * GRID; y++)
    for (let x = 0; x < 2 * GRID; x++)
      close(analysisAt([x, y]), bilinearOf(cells, [x, y]), `render texel (${x}, ${y})`)
})

test('the update never blends the words of a resurrected grid texel with those of a kept one: a texel takes the words of the history it takes', () => {
  // The grid texels from the third column on resurrected — that frame's words: kept whole, no drop,
  // a lift that varies across —; the others not — the last image's: rejected, the whole drop.
  const cells = (x: number) => (x >= 2 ? [1, 1 - x / 8, 0, RESURRECTED] : [0, x / 8, 1, REJECTED])
  const analysisAt = analysisOf(cells)
  for (const y of [0, 3, 7]) {
    // The render texels whose bilinear tap reads both sides: each its own grid texel's words.
    close(analysisAt([3, y]), cells(1), `(3, ${y}): the last image's history, its words`)
    close(analysisAt([4, y]), cells(2), `(4, ${y}): the resurrected history, that frame's words`)
    // The texels whose tap reads one side only: the bilinear tap, as before.
    close(analysisAt([1, y]), bilinearOf(cells, [1, y]), `(1, ${y}): none resurrected`)
    close(analysisAt([6, y]), bilinearOf(cells, [6, y]), `(6, ${y}): all resurrected`)
  }
})

/** The words the shading rejection leaves in a target `GRID` texels a side for an image whose grid
 *  is `image` texels a side and holds `cells`, every texel of the target past it holding `left`, an
 *  earlier, larger image's: each texel of the grid stored as the rejection stores it
 *  (`storeRejection`). */
/** The times the rejection's stores asked the target its size (`textureDimensions`). */
const asked = { dimensions: 0 }
function leftInTarget(cells: (x: number, y: number) => Words, image: number, left: Words) {
  const target = new Map<string, Words>()
  const { storeRejection } = shaderRun<{
    storeRejection: (g: number[], size: number[], words: Words) => void
  }>(rejectShadingShader('rgba8unorm'), ['storeRejection'], {
    rejectionOut: {},
    view: { shadingGrid: [GRID, GRID, 1 / GRID, 1 / GRID] },
    textureDimensions: () => (asked.dimensions++, [GRID, GRID]),
    textureStore: (_: unknown, p: number[], words: Words) => {
      target.set(`${p[0]},${p[1]}`, [...words])
    },
  })
  for (let y = 0; y < image; y++)
    for (let x = 0; x < image; x++) storeRejection([x, y], [image, image], cells(x, y))
  return (x: number, y: number) => target.get(`${x},${y}`) ?? left
}

test('past a smaller image the target holds no words of an earlier one its last row and column read: they blend as in a target of their own size, whichever texel a device starts from (#1636)', () => {
  const image = 3
  const kept = (x: number, y: number) => [x / 4, y / 4, (x + y) / 8, (x + y) % 2 ? REJECTED : 0]
  const resurrected = (x: number, y: number) => [1 - x / 4, y / 8, x / 8, RESURRECTED]
  for (const [cells, left] of [
    [kept, [0.9, 0.8, 0.7, RESURRECTED]],
    [resurrected, [0.1, 0.2, 0.3, REJECTED]],
  ] as const) {
    const own = analysisOf(cells, { image, size: image })
    const target = leftInTarget(cells, image, [...left])
    for (const lower of [false, true]) {
      const analysisAt = analysisOf(target, { image, lower })
      for (let y = 0; y < 2 * image; y++)
        for (let x = 0; x < 2 * image; x++)
          close(
            analysisAt([x, y]),
            own([x, y]),
            `${left[3] === RESURRECTED ? 'kept' : 'resurrected'} image, ${lower ? 'the lower' : 'the upper'} footprint, (${x}, ${y})`,
          )
    }
  }
})

test("the rejection's stores read the target's size from the uniform, never asking the texture (#1636)", () => {
  asked.dimensions = 0
  leftInTarget((x, y) => [x / 4, y / 4, 0, 0], 3, [0, 0, 0, 0])
  assert.equal(asked.dimensions, 0, 'the texels written asked the target its size')
})

/** The stores the rejection's program of the step `step` makes to store one texel `g` of an image
 *  whose grid is three texels a side, in a target of `GRID`. */
function storesAt(step: number, g: number[]) {
  let stores = 0
  const { storeRejection } = shaderRun<{
    storeRejection: (g: number[], size: number[], words: Words) => void
  }>(rejectShadingShader('rgba8unorm'), ['storeRejection'], {
    STEP: step,
    rejectionOut: {},
    view: { shadingGrid: [GRID, GRID, 1 / GRID, 1 / GRID] },
    textureStore: () => {
      stores++
    },
  })
  storeRejection(g, [3, 3], [0, 0, 0, 0])
  return stores
}

test('only the program of the step 2, whose read gathers past the grid, stores past it (#1636)', () => {
  const last = [
    [2, 0],
    [0, 2],
    [2, 2],
  ]
  assert.deepEqual(
    last.map((g) => storesAt(1, g)),
    [1, 1, 1],
    'the step 1: the last column, row and corner',
  )
  assert.deepEqual(
    last.map((g) => storesAt(2, g)),
    [2, 2, 4],
    'the step 2: the last column, row and corner',
  )
})
