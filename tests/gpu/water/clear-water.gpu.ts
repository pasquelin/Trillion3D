// Still, clear water 50 cm deep shows its bed where it stands (`clearWaterPage.ts`), whatever the downsample of the copy it
// reads. A straight edge seen straight down stands on the pixel it has without the water, and at factor 1 the whole row and
// column across it is the dry one: the copy holds the image's own pixels. Pebbles seen from 45° above, at the display's
// size and below it, are all there, within a few pixels of their dry place: the refraction bends by pixels, not by a share of the
// image. No device error.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { BED, CASES, DRY, PEBBLES, TOLERANCE } from './clearWaterCases.ts'
import { edgeOf, pixelOf } from './shownWater.ts'
import type { Shown } from './waterTargetSizePage.ts'

interface Result extends PageProofResult {
  dry?: Shown[]
  wet?: Shown[]
}

/** The two lines of `shown` across the bar, from its middle: to the right, then down. */
function linesOf(shown: Shown) {
  const [width, height] = shown.canvas!,
    x = width! >> 1,
    y = height! >> 1
  return [
    Array.from({ length: width! - x }, (_, k) => pixelOf(shown, x + k, y)),
    Array.from({ length: height! - y }, (_, k) => pixelOf(shown, x, y + k)),
  ]
}

/** What the edges of `wet` fail of the dry ones, one line each. */
function edgeFailures(wet: Shown, dry: Shown, factor: number) {
  const failures: string[] = []
  const want = linesOf(dry)
  linesOf(wet).forEach((line, i) => {
    const [got, stands] = [line, want[i]!].map((of) => edgeOf((k) => of[k]!, of.length))
    if (Math.abs(got! - stands!) > TOLERANCE.edge)
      failures.push(`${wet.name}: the edge ${i} stands at ${got}, not ${stands}`)
    const off = maxOf(line.flatMap((rgb, k) => rgb.map((c, j) => Math.abs(c - want[i]![k]![j]!))))
    if (factor === 1 && off > TOLERANCE.levels)
      failures.push(`${wet.name}: a pixel of line ${i} is ${off} levels off the dry one`)
  })
  return failures
}

/** Where the pebble of channel `channel` stands in `shown`, its light's mean place, and the light it shows, in pixels of
 *  full light: what a coarser copy softens without moving. */
function pebbleOf(shown: Shown, channel: number) {
  const [width, height] = shown.canvas!
  let light = 0,
    across = 0,
    down = 0
  for (let y = 0; y < height!; y++)
    for (let x = 0; x < width!; x++) {
      const seen = srgbToLinear(
        shown.pixels![((height! - 1 - y) * width! + x) * 4 + channel]! / 255,
      )
      if (seen < 2 * BED[channel]!) continue
      light += seen
      across += seen * x
      down += seen * y
    }
  return { light, at: [across / light, down / light] }
}

/** What the pebbles of `wet` fail of the dry ones, one line each. */
function pebbleFailures(wet: Shown, dry: Shown) {
  return PEBBLES.flatMap((_, channel) => {
    const [got, want] = [wet, dry].map((of) => pebbleOf(of, channel))
    assert.ok(want!.light > 50, 'the dry pebble is seen')
    const off = Math.hypot(got!.at[0]! - want!.at[0]!, got!.at[1]! - want!.at[1]!)
    const whole = Math.abs(got!.light / want!.light - 1) < 0.25
    return whole && off <= TOLERANCE.pebble
      ? []
      : [
          `${wet.name}: the pebble ${channel} is ${JSON.stringify(got)}, not ${JSON.stringify(want)}`,
        ]
  })
}

test('still, clear water shows its bed where it stands, at both downsamples of the copy', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'clearWaterPage.ts'),
    'clearWater',
    'run',
  )) as Result
  assert.equal(result.unavailable ?? null, null, String(result.unavailable))
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.errors, [])
  const { dry = [], wet = [] } = result
  assert.deepEqual([dry.length, wet.length], [DRY.length, CASES.length])
  for (const { name, failed, errors } of [...dry, ...wet])
    assert.deepEqual([failed ?? null, errors], [null, []], name)
  const failures = CASES.flatMap(({ scene, scale, factor }, i) => {
    const bare = dry[DRY.findIndex((of) => of.scene === scene && of.scale === scale)]!,
      seen = wet[i]!
    assert.ok(seen.passes.length, `${seen.name}: the water is drawn`)
    return scene === 'edges' ? edgeFailures(seen, bare, factor) : pebbleFailures(seen, bare)
  })
  assert.deepEqual(failures, [])
})
