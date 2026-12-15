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
//  - 3.5 s and 5 s are read and printed, the lift under way, never judged.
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
 * The bounds, first set on reasoning alone and to be set again from the first run's printed numbers
 * (`change`: the mean of a box's pixels' channel steps from the rest image, 0 to 255):
 *  - `LAID_STEPS`: a laid band moves its pixels by at least this many steps on average; a meadow
 *    whose tallest blades fall 80° shows ground and lying blades where tips stood;
 *  - `LAID_OVER_WITNESS`: and by this many times the witness's change and more — the witness, in
 *    still air on frozen sequences, should barely move;
 *  - `RISEN_STEPS`: risen, the band lies within this many steps of the witness's change;
 *  - `RISEN_SHARE`: and keeps at most this share of its change at 0.5 s.
 */
const LAID_STEPS = 6
const LAID_OVER_WITNESS = 4
const RISEN_STEPS = 2
const RISEN_SHARE = 0.15
/** The share of the band's pixels at rest that are blades (green above red and blue) at least: the
 *  meadow is drawn there before anything is judged of its wake. */
const GRASS_SHARE = 0.3

/** Rec. 709 luminance of pixel `i` of `pixels`, 0 to 255. */
const luminance = (pixels: Uint8Array, i: number) =>
  0.2126 * pixels[4 * i]! + 0.7152 * pixels[4 * i + 1]! + 0.0722 * pixels[4 * i + 2]!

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
      if (g > r && g > b) grass++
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
    const reads = shots.map((s) => ({
      after: Number(s.after.toFixed(3)),
      band: readBox(s.pixels, rest.pixels, band, size.width),
      witness: readBox(s.pixels, rest.pixels, witness, size.width),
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
        out: OUT,
      }),
    )
    for (const read of reads) console.log(JSON.stringify(read))

    assert.ok(
      band.x1 - band.x0 >= 8 && band.y1 - band.y0 >= 4,
      `the band is seen: ${JSON.stringify(band)}`,
    )
    assert.ok(atRest.grass >= GRASS_SHARE, `the meadow is drawn over the band: ${atRest.grass}`)
    // The reads' seconds are those asked, to a frame.
    for (const [k, read] of reads.entries())
      assert.ok(read.after - [0.5, 2, 3.5, 5, 7][k]! < 1.5 / 60, `read ${k} at ${read.after} s`)
    const at = (seconds: number) => reads.find((read) => Math.abs(read.after - seconds) < 0.1)!
    // Laid: within the hold, the band apart from its rest, far more than the untouched grass.
    for (const seconds of [0.5, 2]) {
      assert.ok(seconds < trample.hold, `${seconds} s lies within the hold (${trample.hold} s)`)
      const { band: b, witness: w } = at(seconds)
      assert.ok(b.change >= LAID_STEPS, `${seconds} s: the band changed by ${b.change} steps`)
      assert.ok(
        b.change >= LAID_OVER_WITNESS * w.change,
        `${seconds} s: the band changed by ${b.change} steps, the witness by ${w.change}`,
      )
    }
    // Risen: past the lift, back to its rest as the witness is.
    assert.ok(7 > trample.duration, `7 s lies past the lift (${trample.duration} s)`)
    const { band: risen, witness: still } = at(7)
    assert.ok(
      risen.change <= still.change + RISEN_STEPS,
      `7 s: the band lies ${risen.change} steps from its rest, the witness ${still.change}`,
    )
    assert.ok(
      risen.change <= RISEN_SHARE * at(0.5).band.change,
      `7 s: the band keeps ${risen.change} of its ${at(0.5).band.change} steps at 0.5 s`,
    )
  },
)
