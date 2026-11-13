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
 *  lift, drop's complement, bits over 255) — the history's analysis for 8 × 8 render texels. */
const GRID = 4
const RESURRECTED = REJECTION_BITS.resurrected / 255
const REJECTED = REJECTION_BITS.rejected / 255

/** The update's `analysisAt` over the grid `cells(x, y)`: the textures read as the device reads
 *  them — a load, a bilinear tap clamped to the edge, a gather of four in its order. */
function analysisOf(cells: (x: number, y: number) => Words) {
  const grid = { cells }
  const held = (v: number) => Math.min(Math.max(v, 0), GRID - 1)
  const texel = (x: number, y: number) => grid.cells(held(x), held(y))
  const { analysisAt } = shaderRun<{ analysisAt: (c: number[]) => Words }>(
    taaResolveShader(),
    ['analysisAt'],
    {
      view: { shadingStep: [2, 0.5, GRID, GRID], shadingGrid: [GRID, GRID, 1 / GRID, 1 / GRID] },
      rejection: {},
      historySampler: {},
      textureLoad: (_: unknown, c: number[]) => [...texel(c[0], c[1])],
      textureSampleLevel: (_: unknown, __: unknown, uv: number[]) => {
        const [x, y] = [uv[0] * GRID - 0.5, uv[1] * GRID - 0.5]
        const [x0, y0] = [Math.floor(x), Math.floor(y)]
        const [fx, fy] = [x - x0, y - y0]
        return [0, 1, 2, 3].map(
          (k) =>
            texel(x0, y0)[k] * (1 - fx) * (1 - fy) +
            texel(x0 + 1, y0)[k] * fx * (1 - fy) +
            texel(x0, y0 + 1)[k] * (1 - fx) * fy +
            texel(x0 + 1, y0 + 1)[k] * fx * fy,
        )
      },
      textureGather: (component: number, _: unknown, __: unknown, uv: number[]) => {
        const [x0, y0] = [Math.floor(uv[0] * GRID - 0.5), Math.floor(uv[1] * GRID - 0.5)]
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
  // The grid texels from the third column on resurrected — that frame's words: kept whole, lifted,
  // no drop —; the others not — the last image's: rejected, no lift, the whole drop.
  const kept = [1, 1, 0, RESURRECTED]
  const rejected = [0, 0, 1, REJECTED]
  const cells = (x: number) => (x >= 2 ? kept : rejected)
  const analysisAt = analysisOf(cells)
  for (const y of [0, 3, 7]) {
    // The render texels whose bilinear tap reads both sides: each its own grid texel's words.
    close(analysisAt([3, y]), rejected, `(3, ${y}): the last image's history, its words`)
    close(analysisAt([4, y]), kept, `(4, ${y}): the resurrected history, that frame's words`)
    // The texels whose tap reads one side only: the bilinear tap, as before.
    close(analysisAt([1, y]), bilinearOf(cells, [1, y]), `(1, ${y}): none resurrected`)
    close(analysisAt([6, y]), bilinearOf(cells, [6, y]), `(6, ${y}): all resurrected`)
  }
})
