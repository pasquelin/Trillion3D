// A walker's wake in a meadow of blades (`wakePage.ts`): a node the page moves (`meadow.addPusher`)
// walks 4 m through the grass at 1.4 m/s on the world's clock — a fixed time step, the proof's own
// —, still air, under a sun, seen from the side and a little above. Read against the same pixels at
// rest, before the walk:
//
//  - 0.5 s and 2 s after the walker crossed it, within the hold (`trampleHold`, 2.5 s by default),
//    the band of its path stands apart from the rest image, by far more than the grass beside the
//    path at the same depth, which the walk never touched, does: the blades lie down there;
//  - 7 s after, past the lift (`trampleDuration`, 5 s by default), the band is back to its rest
//    image, as close to it as the witness is, and its change a small share of the one at 0.5 s;
//  - 3.5 s and 5 s are read and printed, the lift under way, never judged;
//  - at rest and at each read, the band's mean luminance against the witness's (`laidGround`): the
//    fine grass under the blades laid where the walker trod (`layPass.ts`), lighter while it lies,
//    back to its rest's gap once it stands up. Printed, not judged till a run sets its bound;
//    beside it the spread of the band's luminance (`spread`, its standard deviation), which the
//    laid blades' streaks, tones and ragged rim keep above `LAID_SPREAD` within the hold — a band
//    laid as one even paint would read flat.
//
// Each read prints, beside its numbers, what the blades' shadows counted at its image, their
// counters copied back once it landed (`BLADE_SHADOW_WORD`): the pages drawn in the moving pose,
// those the room refused, the cells and items the moving pages asked, the pages kept still; and
// the shadows' resolution bias it was drawn at (`ShadowBias`), held by the page: every image is
// read at the rest's, the pool's none — a bias that moved would draw the maps a level apart, the
// band's change then the bias's, not the wake's.
//
// Every image is written as a PNG under `.mesure/out/grass-wake/` (rest, each second read, and the
// 0.5 s image with the band in red and the witness in blue), for an eye to judge; rule 10 deletes
// them once their numbers are posted.
//
//   node bench/dawn/proofs.ts tests/gpu/grass/wake.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { runPageOnDawn } from '../../kit/device/onDawn.ts'
import type { Box, Shot, WakeReading } from './wakePage.ts'

/** Where the images go: the measures' outputs (rule 10). */
const OUT = join(REPOSITORY_ROOT, '.mesure/out/grass-wake')

/**
 * The bounds, set from the runs on Dawn (80 blades a square metre, the defaults' wake), `change`
 * being the mean of a box's pixels' channel steps from the rest image, 0 to 255. Measured at a
 * `trampleDepth` of 0.5: the band 4.7 steps at 0.5 s, 3.15 to 3.2 at 2 s, 0.6 at 3.5 s, 0.0 at 7 s;
 * the witness 0.001 at most once the shadows' pages hold their blades.
 *  - `LAID_STEPS`: a laid band moves its pixels by at least this many steps on average;
 *  - `STILL_STEPS`: the untouched grass moves by at most this many at every read — no shadow of a
 *    blade lost, the walk or not;
 *  - `RISEN_STEPS`: risen, the band lies within this many steps of its rest: the image it had.
 */
const LAID_STEPS = 2.5
const STILL_STEPS = 0.25
const RISEN_STEPS = 0.25
/** The share of the band's pixels at rest that are blades (green near red or above it, well above
 *  blue: the bare ground is browner) at least: the meadow is drawn there before anything is judged
 *  of its wake. Measured 0.21 over the band, 0.07 over the bare ground's foot of the image. */
const GRASS_SHARE = 0.12
/** The least standard deviation of the band's luminance, 0 to 255, within the hold: the laid
 *  fine grass shows its blades, no even paint. Measured 15.7 to 16.2 at 0.5 s and 2 s. */
const LAID_SPREAD = 12

/** Rec. 709 luminance of pixel `i` of `pixels`, 0 to 255. */
const luminance = (pixels: Uint8Array, i: number) =>
  0.2126 * pixels[4 * i]! + 0.7152 * pixels[4 * i + 1]! + 0.0722 * pixels[4 * i + 2]!

/** The mean Rec. 709 luminance of a box of `pixels` (`width` pixels a row), 0 to 255. */
function meanLuminance(pixels: Uint8Array, box: Box, width: number) {
  let sum = 0,
    n = 0
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      sum += luminance(pixels, y * width + x)
      n++
    }
  return sum / n
}

/** The standard deviation of the Rec. 709 luminance of a box of `pixels`, 0 to 255. */
function luminanceSpread(pixels: Uint8Array, box: Box, width: number) {
  const mean = meanLuminance(pixels, box, width)
  let sum = 0,
    n = 0
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      sum += (luminance(pixels, y * width + x) - mean) ** 2
      n++
    }
  return Math.sqrt(sum / n)
}

/** The band's mean luminance less the witness's in `pixels`: how much lighter the trodden path
 *  reads than the grass beside it. */
const bandOverWitness = (pixels: Uint8Array, band: Box, witness: Box, width: number) =>
  meanLuminance(pixels, band, width) - meanLuminance(pixels, witness, width)

/** What a box of `image` shows against the same box of `rest` (`width` pixels a row): the mean of
 *  its pixels' channel steps from it (`change`), the mean step of its luminance, signed — lighter
 *  above zero — (`shift`), and the share of its pixels at rest that are blades (`grass`). */
function readBox(image: Uint8Array, rest: Uint8Array, box: Box, width: number) {
  let change = 0,
    shift = 0,
    grass = 0,
    n = 0
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      const i = y * width + x
      for (let c = 0; c < 3; c++) change += Math.abs(image[4 * i + c]! - rest[4 * i + c]!) / 3
      shift += luminance(image, i) - luminance(rest, i)
      const [r, g, b] = [rest[4 * i]!, rest[4 * i + 1]!, rest[4 * i + 2]!]
      if (g >= 0.92 * r && g > 1.2 * b) grass++
      n++
    }
  return { change: change / n, shift: shift / n, grass: grass / n, pixels: n }
}

/** `pixels` (`width` pixels a row) with the outline of `box` drawn in `color`, two pixels wide,
 *  within the image: a box at its edge is drawn where it lies in it. */
function outlined(pixels: Uint8Array, box: Box, width: number, color: readonly number[]) {
  const height = pixels.length / 4 / width
  const paint = (x: number, y: number) => {
    if (x >= 0 && x < width && y >= 0 && y < height)
      pixels.set([...color, 255], 4 * (y * width + x))
  }
  for (let t = 0; t < 2; t++) {
    for (let x = box.x0; x < box.x1; x++) {
      paint(x, box.y0 + t)
      paint(x, box.y1 - 1 - t)
    }
    for (let y = box.y0; y < box.y1; y++) {
      paint(box.x0 + t, y)
      paint(box.x1 - 1 - t, y)
    }
  }
  return pixels
}

/** Writes every image read as a PNG under `OUT`, top row first, and the 0.5 s one outlined. */
function writeImages({ size, rest, shots, band, witness }: WakeReading) {
  mkdirSync(OUT, { recursive: true })
  const png = (name: string, pixels: Uint8Array) =>
    writeFileSync(join(OUT, `${name}.png`), encodePng(size.width, size.height, pixels, true))
  const name = (s: Shot) => `after-${s.after.toFixed(2).replace('.', '_')}s`
  png('rest', rest.pixels)
  for (const s of shots) png(name(s), s.pixels)
  const boxes = Uint8Array.from(shots[0]!.pixels)
  outlined(boxes, band, size.width, [255, 0, 0])
  outlined(boxes, witness, size.width, [0, 80, 255])
  png(`${name(shots[0]!)}-boxes`, boxes)
}

test(
  'a walker through the blades leaves a wake that lies through the hold and stands back up after the lift',
  { timeout: 300_000 },
  async () => {
    const reading = await runPageOnDawn(
      join(import.meta.dirname, 'wakePage.ts'),
      'grassWake',
      (page: typeof import('./wakePage.ts')) => page.run(),
      undefined,
    )
    writeImages(reading)
    const { size, rest, shots, band, witness, trample, walk, frames } = reading
    const atRest = readBox(rest.pixels, rest.pixels, band, size.width)
    // Each read with what the blades' shadows counted at its image (`BLADE_SHADOW_WORD`): the
    // pages listed in the moving pose, those the room refused, the cells the moving ones asked.
    const reads = shots.map((s) => ({
      after: Number(s.after.toFixed(3)),
      band: readBox(s.pixels, rest.pixels, band, size.width),
      witness: readBox(s.pixels, rest.pixels, witness, size.width),
      shadows: s.shadows,
      bias: s.bias,
    }))
    // Every number first, printed whole, then judged: a check that fails hides none after it.
    console.log(
      JSON.stringify({
        size,
        band,
        witness,
        trample,
        walk,
        frames,
        grassAtRest: atRest.grass,
        shadowsAtRest: rest.shadows,
        biasAtRest: rest.bias,
        out: OUT,
      }),
    )
    for (const read of reads) console.log(JSON.stringify(read))
    // The laid fine grass: the band's luminance over the witness's at rest, then at each read and
    // how far that gap moved from its rest's.
    // The spread of the band's luminance beside it, and the witness's.
    const gapAtRest = bandOverWitness(rest.pixels, band, witness, size.width)
    const spreads = (pixels: Uint8Array) => ({
      spread: Number(luminanceSpread(pixels, band, size.width).toFixed(3)),
      witnessSpread: Number(luminanceSpread(pixels, witness, size.width).toFixed(3)),
    })
    console.log(
      JSON.stringify({
        laidGround: { atRest: Number(gapAtRest.toFixed(3)), ...spreads(rest.pixels) },
      }),
    )
    const laidSpreads: { after: number; spread: number }[] = []
    for (const s of shots) {
      const gap = bandOverWitness(s.pixels, band, witness, size.width)
      const after = Number(s.after.toFixed(3)),
        spread = spreads(s.pixels)
      laidSpreads.push({ after: s.after, spread: spread.spread })
      console.log(
        JSON.stringify({ laidGround: { after, gap, lighter: gap - gapAtRest, ...spread } }),
      )
    }

    assert.ok(
      band.x1 - band.x0 >= 8 && band.y1 - band.y0 >= 4,
      `the band is seen: ${JSON.stringify(band)}`,
    )
    assert.ok(atRest.grass >= GRASS_SHARE, `the meadow is drawn over the band: ${atRest.grass}`)
    // One bias for every image: the pool's held at none, the memory grant's that of the rest.
    assert.equal(rest.bias.pool, 0, "the pool's dynamic resolution is held off")
    for (const read of reads)
      assert.deepEqual(read.bias, rest.bias, `${read.after.toFixed(2)} s: drawn at the rest's bias`)
    // The reads' seconds are those asked, to a frame.
    for (const [k, read] of reads.entries())
      assert.ok(read.after - [0.5, 2, 3.5, 5, 7][k]! < 1.5 / 60, `read ${k} at ${read.after} s`)
    const at = (seconds: number) => reads.find((read) => Math.abs(read.after - seconds) < 0.1)!
    // Untouched: the witness keeps its rest at every read, during the walk and after it.
    for (const read of reads)
      assert.ok(
        read.witness.change <= STILL_STEPS,
        `${read.after.toFixed(2)} s: the untouched grass moved by ${read.witness.change} steps`,
      )
    // Laid: within the hold, the band apart from its rest.
    for (const seconds of [0.5, 2]) {
      assert.ok(seconds < trample.hold, `${seconds} s lies within the hold (${trample.hold} s)`)
      const { band: b } = at(seconds)
      assert.ok(b.change >= LAID_STEPS, `${seconds} s: the band changed by ${b.change} steps`)
    }
    // Laid, the fine grass shows its blades: the band's luminance spread within the hold.
    for (const { after, spread } of laidSpreads)
      if (after < trample.hold)
        assert.ok(
          spread >= LAID_SPREAD,
          `${after.toFixed(2)} s: the laid band spreads by ${spread} steps, an even paint`,
        )
    // Risen: past the lift, the band back to the image it had at rest.
    assert.ok(7 > trample.duration, `7 s lies past the lift (${trample.duration} s)`)
    const risen = at(7).band
    assert.ok(risen.change <= RISEN_STEPS, `7 s: the band lies ${risen.change} steps from its rest`)
  },
)
