// The ground grid's laws, measured on generated views of the plane by the shipped program run pixel
// by pixel (`guideGrid.fixture.ts`): at rest no moiré, walking slowly or fast no more flicker than
// the same grid drawn finer, no step in the fade towards the horizon, lines of their width on the
// screen at every distance, the finest lines where their step puts them far from the origin, and
// a way of lines faded alone only where the bound of `fadeWays` lets it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gridLook } from './guideGrid.ts'
import { gridRect } from './guideGridView.ts'
import {
  footprint,
  gridInk,
  gridUniform,
  nearnessAt,
  rowAhead,
  type GridCamera,
} from './guideGrid.fixture.ts'
import {
  BANDS,
  LOOK,
  RATIO,
  RATIOS,
  VIEW,
  bandRows,
  flicker,
  moire,
} from './guideGridLaw.fixture.ts'

/** The generated views: the maintainer's (8 m up, 22° down, 50°), and four others, low, grazing,
 *  high and at the start, each turned so that the lines run aslant. */
const CAMERAS: Record<string, GridCamera> = {
  maintainer: { height: 8, pitch: -22, yaw: 23, fov: 50, x: 3.3, z: -7.1 },
  low: { height: 1.7, pitch: -12, yaw: 37, fov: 60, x: -12.21, z: 4.4 },
  grazing: { height: 0.6, pitch: -3, yaw: 61, fov: 50, x: 0.77, z: 1.3 },
  high: { height: 40, pitch: -40, yaw: 12, fov: 45, x: 101.1, z: -55.5 },
  start: { height: 5, pitch: -30, yaw: 0, fov: 50, x: 0.13, z: 9.9 },
}

/** The view the haze is read on. */
const HAZE_VIEW = [960, 540] as const
/** The design's ceiling of the moiré, a share of a line's contrast. */
const MOIRE_MOST = 0.01
/** The most flicker of a band walking, over the same grid drawn twice finer: measured at most 0.94
 *  walking an eighth of a pixel an image and 1.12 three pixels an image; a box of a pixel in place of
 *  the tent measured 1.48 slowly. */
const FLICKER_MOST = { slow: 1, fast: 1.25 }
/** The flicker of a band with no line left in it, in shares of a line's contrast squared: under a
 *  ten-thousandth of the contrast from one step to the next, its rounding (measured 6e-12 where
 *  the fade near the horizon has taken the lines of the grazing view's far band). */
const FLICKER_NONE = 1e-8

test('at rest the grid shows no moiré: under 1 % of a line’s contrast at every view and band, at one and two image pixels to the CSS pixel', () => {
  // Every view and band measured, then each one over the ceiling named.
  const over: string[] = []
  for (const ratio of RATIOS)
    for (const [name, camera] of Object.entries(CAMERAS))
      for (const band of BANDS) {
        const from = bandRows(camera, band, 16)
        if (from === undefined) continue
        const measured = moire(camera, from, ratio)
        const said = `${ratio} ${name} ${band[0]}: ${(measured * 100).toFixed(3)} %`
        console.log(`moire ${said}`)
        if (measured >= MOIRE_MOST) over.push(said)
      }
  assert.deepEqual(over, [], 'over the ceiling of the moiré')
})

test('walking slowly or fast the grid flickers no more than the same grid drawn twice finer, at one and two image pixels to the CSS pixel', () => {
  for (const pixels of RATIOS)
    for (const name of ['maintainer', 'grazing'])
      for (const band of BANDS) {
        const camera = CAMERAS[name]!
        const from = bandRows(camera, band, 8)
        if (from === undefined) continue
        // An eighth of a pixel an image, then three pixels an image.
        for (const [regime, slide] of [
          ['slow', 0.125],
          ['fast', 3],
        ] as const) {
          const drawn = flicker(camera, from, [slide, 1, pixels], 10)
          const ratio = drawn / flicker(camera, from, [slide, 2, pixels], 10)
          console.log(`flicker ${pixels} ${name} ${band[0]} ${regime} ${ratio.toFixed(2)}`)
          // A band the fade has emptied holds rounding alone: nothing there flickers.
          assert.ok(
            drawn < FLICKER_NONE || ratio < FLICKER_MOST[regime],
            `${pixels} ${name} ${band[0]} ${regime}: ${ratio.toFixed(2)}`,
          )
        }
      }
})

/** The mean of the sixteen greatest of `values`. */
function topSixteen(values: number[]) {
  const top = values.sort((a, b) => b - a).slice(0, 16)
  return top.reduce((sum, v) => sum + v, 0) / top.length
}

test('the grid fades into the horizon with no step: row by row, its ink changes no more than the haze', () => {
  let rows = 0
  const steps: string[] = []
  const look = gridLook({ step: 0.5 })
  for (const [name, camera] of Object.entries(CAMERAS)) {
    // The haze is a band some f / 20 pixels high: read on a view of 960 by 540, its rows alone.
    const [width, tall] = HAZE_VIEW
    const u = gridUniform(look, camera, HAZE_VIEW, RATIO)
    const middle = width / 2
    const height = Math.max(camera.height, look.hazeLeast)
    // From where the haze starts up to the horizon, or the top of the view.
    const first = Math.min(tall - 1, Math.floor(rowAhead(u, middle, look.hazeWhole * height)))
    const horizon = Math.max(0, Math.ceil(rowAhead(u, middle, Infinity)))
    if (first <= horizon) continue
    const ink = gridInk(u, width, horizon, first + 1)
    const haze = (row: number) => {
      const t = (nearnessAt(u, middle, row + 0.5) - u[52]!) / (u[53]! - u[52]!)
      const c = Math.min(Math.max(t, 0), 1)
      return c * c * (3 - 2 * c)
    }
    let last: number | undefined
    for (let row = first; row >= horizon; row--) {
      const alphas = Array.from(
        { length: width },
        (_, k) => ink[((row - horizon) * width + k) * 4 + 3]!,
      )
      const strongest = topSixteen(alphas)
      if (haze(row) <= 0) assert.equal(strongest, 0, `${name} row ${row}: nothing past the haze`)
      if (haze(row) >= 0.25)
        assert.ok(strongest > 0, `${name} row ${row}: something where it shows`)
      if (last !== undefined) {
        const allowed = Math.abs(haze(row) - haze(row + 1)) + 1 / 32
        if (Math.abs(strongest - last) > allowed)
          steps.push(
            `${name} row ${row}: ${Math.abs(strongest - last).toFixed(4)} over ${allowed.toFixed(4)}`,
          )
      }
      last = strongest
      rows++
    }
  }
  assert.ok(rows > 30, `${rows} rows of haze read`)
  assert.deepEqual(steps, [], 'steps in the fade towards the horizon')
})

test('a line keeps its width on the screen at every distance, at one and two image pixels to the CSS pixel', () => {
  for (const ratio of [1, 2]) {
    // Straight ahead: the lines across z run along the rows, their width read down a column.
    const camera: GridCamera = { height: 0.5, pitch: -40, yaw: 0, fov: 50, x: 0.37, z: 0.8 }
    const look = LOOK
    const [width, height] = VIEW
    const u = gridUniform(look, camera, VIEW, ratio)
    const ink = gridInk(u, width, 0, height)
    const whole = look.fadeWhole * ratio
    const widths: Record<'minor' | 'major', number[]> = { minor: [], major: [] }
    for (let k = -400; k <= 10; k++) {
      // The line's place from the eye's foot, as the map reads it.
      const z = k * look.step - u[7]!
      const row = (u[17]! - z * u[18]!) / (z * u[14]! - u[13]!) - 0.5
      if (row < 6 || row > height - 7) continue
      const { footZ } = footprint(u, width / 2, row + 0.5)
      // Whole: its own size and the one under it shown whole, the haze not begun.
      // Ten pixels apart at least: the next line out of the window the width is summed over.
      const apart = Math.max(whole + 2, 10)
      if (look.step / footZ < apart || nearnessAt(u, width / 2, row) < u[53]!) continue
      const major = k % 10 === 0
      if (major && look.step / footZ < whole) continue
      // A width in pixels of the screen, whatever the ratio.
      const drawn = major ? look.majorWidth : look.width
      for (let column = 8; column < width - 8; column++) {
        let sum = 0,
          crossed = false
        for (let r = Math.round(row) - 4; r <= Math.round(row) + 4; r++) {
          sum += ink[(r * width + column) * 4 + 3]!
          // Away from the lines across x, which cross the column aslant.
          const at = footprint(u, column + 0.5, r + 0.5)
          const place = (at.x + u[6]!) / look.step
          crossed ||= (Math.abs(place - Math.round(place)) * look.step) / at.footX < 3
        }
        if (crossed) continue
        widths[major ? 'major' : 'minor'].push(sum / drawn)
      }
    }
    for (const [kind, found] of Object.entries(widths)) {
      assert.ok(found.length >= 8, `${kind} at ${ratio}: lines measured`)
      const mean = found.reduce((s, v) => s + v, 0) / found.length
      const spread = Math.sqrt(found.reduce((s, v) => s + (v - mean) ** 2, 0) / found.length)
      assert.ok(Math.abs(mean - 1) <= 0.05, `${kind} at ${ratio}: ${mean.toFixed(3)} of its width`)
      assert.ok(spread <= 0.03, `${kind} at ${ratio}: ${spread.toFixed(3)} from one to the next`)
    }
  }
})

test('the finest lines are the step, 10 km from the origin as near it', () => {
  const look = LOOK
  const [width, height] = VIEW
  for (const far of [0, 10_000, 20_000]) {
    const camera: GridCamera = {
      height: 3,
      pitch: -25,
      yaw: 31,
      fov: 50,
      x: far + 0.3,
      z: 0.7 - far,
    }
    const u = gridUniform(look, camera, VIEW, RATIO)
    const ink = gridInk(u, width, height / 2, height)
    let inked = 0
    for (let row = height / 2; row < height; row++)
      for (let column = 0; column < width; column++) {
        if (ink[((row - height / 2) * width + column) * 4 + 3]! < 0.5) continue
        // Its point on the plane, from the origin, in double precision: on a multiple of the step,
        // across x or across z, within two pixels.
        const at = footprint(u, column + 0.5, row + 0.5)
        const off = (place: number, foot: number) =>
          (Math.abs(place / look.step - Math.round(place / look.step)) * look.step) / foot
        const pixels = Math.min(off(at.x + u[6]!, at.footX), off(at.z + u[7]!, at.footZ))
        assert.ok(
          pixels <= 2,
          `${far} m away, pixel ${column}, ${row}: ${pixels.toFixed(2)} px off`,
        )
        inked++
      }
    assert.ok(inked > 200, `${far} m away: ${inked} pixels inked`)
  }
})

test('a way of lines fades alone only where its lines stand fadeGone / fadeWays apart at least', () => {
  // A hatching: in a band of eight rows, the lines of a size one way laying under half the ink of
  // the other way's. Measured where the pixel lies on a line of that size of one way alone.
  const camera = CAMERAS.grazing!
  for (const ways of [LOOK.fadeWays, 1.15, 1.5]) {
    const look = { ...LOOK, fadeWays: ways }
    const u = gridUniform(look, camera, VIEW, RATIO)
    const [width, height] = VIEW
    const ink = gridInk(u, width, 0, height)
    const least = (look.fadeGone * RATIO) / ways
    for (let top = 0; top + 8 <= height; top += 8)
      for (let level = 0; level < look.levels; level++) {
        const size = look.step * 10 ** level
        const sums = [0, 0],
          counts = [0, 0],
          spaces = [0, 0]
        for (let row = top; row < top + 8; row++)
          for (let column = 0; column < width; column++) {
            const at = footprint(u, column + 0.5, row + 0.5)
            const place = [at.x + u[6]!, at.z + u[7]!]
            const foot = [at.footX, at.footZ]
            const off = place.map(
              (p, w) => (Math.abs(p / size - Math.round(p / size)) * size) / foot[w]!,
            )
            // The nearest line of the size, one of a larger size too: left to that size.
            const coarser = place.map((p) => Math.round(p / size) % 10 === 0)
            for (let w = 0; w < 2; w++)
              if (off[w]! < 0.25 && off[1 - w]! > 3 && !coarser[w]) {
                sums[w]! += ink[(row * width + column) * 4 + 3]!
                counts[w]!++
                spaces[w]! += size / foot[w]!
              }
          }
        if (!counts[0] || !counts[1]) continue
        const [a, b] = [sums[0]! / counts[0]!, sums[1]! / counts[1]!]
        for (const [faint, strong, way] of [
          [a, b, 0],
          [b, a, 1],
        ] as const)
          if (strong > 0.05 && faint < strong / 2)
            assert.ok(
              spaces[way]! / counts[way]! >= 0.9 * least,
              `fadeWays ${ways}, rows ${top}, size ${level}: a hatching ${(spaces[way]! / counts[way]!).toFixed(2)} px apart`,
            )
      }
  }
})

test('the grid’s pass is scissored to where it lays ink: none outside, none of it cut', () => {
  const rect = new Int32Array(4)
  const look = gridLook({ step: 0.5 })
  const [width, height] = VIEW
  let cut = 0
  for (const [name, camera] of Object.entries(CAMERAS)) {
    const u = gridUniform(look, camera, VIEW, RATIO)
    const ink = gridInk(u, width, 0, height)
    const any = gridRect(u, rect)
    const [x, y, w, h] = rect
    for (let row = 0; row < height; row++)
      for (let column = 0; column < width; column++) {
        const inside = any && column >= x! && column < x! + w! && row >= y! && row < y! + h!
        if (inside) continue
        cut++
        assert.equal(ink[(row * width + column) * 4 + 3], 0, `${name} ${column}, ${row}: ink cut`)
      }
  }
  assert.ok(cut > (width * height) / 4, `${cut} pixels left out over the views`)
})
