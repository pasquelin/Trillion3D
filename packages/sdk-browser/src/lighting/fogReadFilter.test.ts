// The filter a surface reads the fog's volume through (`fogSampleFiltered`, `./fog/readWgsl.ts`), run
// as shipped (`fogRun`): its default, and why it is the cubic one — on the volume's coarse grid a
// slanted edge (a spot's cone, a fog sphere's rim) is a ramp one cell wide, and the half-value contour
// the linear read draws of it turns a corner at every column of texel centres, the stairs of the
// image; the cubic B-spline's turns none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { near } from '../../../math/src/float/near.fixture.ts'
import {
  VOLUMETRIC_FOG_FILTERS,
  VOLUMETRIC_FOG_RULES,
} from '../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import { fogBlockOf } from './fog/readWgsl.ts'
import { FOG_VIEW_SLOT, FOG_VIEW_SLOTS } from './fog/viewSlots.ts'
import { CAM, image, viewBlockOf } from './fogVolumeRun.fixture.ts'
import { fogRun } from './fogShaderRun.fixture.ts'

const DEFAULT = VOLUMETRIC_FOG_RULES.volumetricFogReadFilter.default

test('a surface reads the volume through the tricubic filter by default, as the file’s defaults say', () => {
  assert.equal(DEFAULT, 'tricubic')
  const block = viewBlockOf(image(CAM))
  assert.equal(block[FOG_VIEW_SLOT.forward][3], VOLUMETRIC_FOG_FILTERS.indexOf('tricubic'))
  // The defaults the contract's file lists, and the tag over the rule, name the rule's own.
  const source = readFileSync(
    new URL('../../../sdk-core/src/contracts/volumetricFogOptions.ts', import.meta.url),
    'utf8',
  )
  assert.match(source, new RegExp(`\`volumetricFogReadFilter\`, [^\`;]*\`${DEFAULT}\``))
  assert.match(source, new RegExp(`@defaultValue "${DEFAULT}" \\*/\\s*volumetricFogReadFilter:`))
})

/** The cells across and down the fake volume, and a cell's side in pixels at the `low` level. */
const CELLS = 32
/** `∫ clamp(z, 0, 1) dz`, from 0. */
const ramp = (z: number) => (z <= 0 ? 0 : z < 1 ? (z * z) / 2 : z - 0.5)
/** The share of cell `(i, j)` (unit cells) under the line `y = y0 + s·x`: the half-plane's coverage,
 *  exact, the field the volume converges to under its moving samples. */
const coverage = (i: number, j: number, s: number, y0: number) => {
  const a = y0 + s * i - j
  return s === 0 ? Math.min(1, Math.max(0, a)) : (ramp(a + s) - ramp(a)) / s
}

/** The shipped read over a volume of `CELLS²` cells (one slice: the depth carries nothing) holding the
 *  coverage of `y < y0 + s·x`, read through `filter`; the fake texture filters as the hardware does,
 *  bilinear between texel centres, held at the edge. Answers the read at `(x, y)` in cells and the
 *  texel values. */
function edgeRead(filter: (typeof VOLUMETRIC_FOG_FILTERS)[number], s: number, y0: number) {
  const f = Array.from({ length: CELLS }, (_, j) =>
    Array.from({ length: CELLS }, (_, i) => coverage(i, j, s, y0)),
  )
  const at = (i: number, j: number) =>
    f[Math.min(CELLS - 1, Math.max(0, j))][Math.min(CELLS - 1, Math.max(0, i))]
  const bilinear = (uvw: number[]) => {
    const [u, v] = [uvw[0] * CELLS - 0.5, uvw[1] * CELLS - 0.5]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [a, b] = [u - i, v - j]
    const row = (r: number) => at(i, r) * (1 - a) + at(i + 1, r) * a
    return [row(j) * (1 - b) + row(j + 1) * b, 0, 0, 1]
  }
  const fogView = Array.from({ length: FOG_VIEW_SLOTS }, () => [0, 0, 0, 0])
  fogView[FOG_VIEW_SLOT.forward] = [0, 0, -1, VOLUMETRIC_FOG_FILTERS.indexOf(filter)]
  fogView[FOG_VIEW_SLOT.grid] = [CELLS, CELLS, 1, 16]
  fogView[FOG_VIEW_SLOT.uv] = [1, 1, 1, 1]
  const run = fogRun<{ fogSampleFiltered: (uvw: number[]) => number[] }>(
    undefined,
    ['fogSampleFiltered'],
    {
      resources: {
        block: fogBlockOf({ group: 0, volume: 1, sampler: 2 }),
        scope: {
          fogVolume: {},
          fogSampler: {},
          textureSampleLevel: (...a: number[][]) => bilinear(a[2]),
        },
      },
      fogView,
    },
  )
  const read = (x: number, y: number) => run.fogSampleFiltered([x / CELLS, y / CELLS, 0.5])[0]
  /** The half-value contour's height over `x`, by bisection about the true edge. */
  const contour = (x: number) => {
    let [lo, hi] = [y0 + s * x - 3, y0 + s * x + 3]
    for (let k = 0; k < 64; k++) {
      const mid = (lo + hi) / 2
      if (read(x, mid) > 0.5) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  return { at, contour }
}

/** The contour's slope on the right of `x` less its slope on the left, over steps of `h` cells. */
const turn = (contour: (x: number) => number, x: number, h: number) =>
  (contour(x + h) - 2 * contour(x) + contour(x - h)) / h

test('a slanted edge’s contour turns corners through the linear read, through the cubic one none', () => {
  for (const degrees of [7, 18, 31])
    for (const y0 of [12, 12.37]) {
      const s = Math.tan((degrees * Math.PI) / 180)
      const linear = edgeRead('trilinear', s, y0)
      const cubic = edgeRead(DEFAULT, s, y0).contour
      let corners = 0
      for (let i = 10; i < 22; i++) {
        // On the column of texel centres x = i + ½ the bilinear field is linear in y and its slope
        // along x jumps by the second difference of the texels: the contour's slope by that over
        // ∂f/∂y — none where the edge crosses no row there, a corner where it does.
        const [x, at] = [i + 0.5, linear.at]
        const y = linear.contour(x)
        const j = Math.floor(y - 0.5)
        const v = y - 0.5 - j
        const dx = (k: number) =>
          (1 - v) * (at(k + 1, j) - at(k, j)) + v * (at(k + 1, j + 1) - at(k, j + 1))
        const corner = (dx(i - 1) - dx(i)) / (at(i, j + 1) - at(i, j))
        const where = `${degrees}° y0 ${y0} column ${i}`
        if (Math.abs(corner) < 1e-9) continue
        corners++
        near([turn(linear.contour, x, 1e-5)], [corner], `${where} linear`, 1e-3 * Math.abs(corner))
        // The cubic read's contour has a continuous slope: its turn over h is its curvature times h,
        // halved with h — no corner, where the linear one keeps the whole of its own.
        const [wide, narrow] = [turn(cubic, x, 2e-4), turn(cubic, x, 1e-4)]
        near([narrow], [wide / 2], `${where} cubic, linear in h`, 1e-2 * Math.abs(wide) + 1e-9)
      }
      assert.ok(corners >= 2, `${degrees}° y0 ${y0}: ${corners} corners`)
    }
})

test('an edge along the rows: the linear contour sits up to 3/2 − √2 of a cell off it, the cubic one closer', () => {
  // Rows k cover clamp(y0 − k, 0, 1): the texel centre a height t ∈ [0, ½] under the edge reads ½ + t,
  // the next one up 0, so the linear contour lies t(½ − t)/(½ + t) past the edge, at most 3/2 − √2, at
  // t = 1/√2 − ½.
  const t = Math.SQRT1_2 - 0.5
  const y0 = 12.5 + t
  const linear = edgeRead('trilinear', 0, y0).contour(15.3) - y0
  near([Math.abs(linear)], [1.5 - Math.SQRT2], 'linear', 1e-9)
  // The cubic B-spline over the same rows, written out: Σ B(y − k − ½)·clamp(y0 − k, 0, 1) = ½.
  const spline = (d: number) => {
    const a = Math.abs(d)
    return a < 1 ? 2 / 3 - a * a + (a * a * a) / 2 : a < 2 ? (2 - a) ** 3 / 6 : 0
  }
  const sum = (y: number) => {
    let total = 0
    for (let k = Math.floor(y) - 3; k <= Math.floor(y) + 3; k++)
      total += spline(y - k - 0.5) * Math.min(1, Math.max(0, y0 - k))
    return total
  }
  let [lo, hi] = [y0 - 2, y0 + 2]
  for (let k = 0; k < 64; k++)
    [lo, hi] = sum((lo + hi) / 2) > 0.5 ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2]
  const cubic = edgeRead(DEFAULT, 0, y0).contour(15.3) - y0
  near([cubic], [(lo + hi) / 2 - y0], 'cubic, as the spline written out', 1e-9)
  assert.ok(Math.abs(cubic) < Math.abs(linear), `cubic ${cubic} against linear ${linear}`)
})
