// Still, clear water 50 cm deep shows its bed where Snell's law puts it (`clearWaterPage.ts`), whatever the downsample of the
// copy it reads, in perspective and in an orthographic view, at the display's size and below it. Under an index of one it is the
// bed seen without the water: a straight edge stands on its pixel, and at factor 1 the whole row and column across it is
// the dry one, for the copy holds the image's own pixels. No device error.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  BAR,
  BED,
  CASES,
  DRY,
  PEBBLES,
  TOLERANCE,
  shiftOf,
  type ClearWaterCase,
} from './clearWaterCases.ts'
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

/** What the edges of `wet`, of the case `kase`, fail of the dry ones moved as the water bends them, one line each. */
function edgeFailures(wet: Shown, dry: Shown, kase: ClearWaterCase) {
  const failures: string[] = [],
    { index, factor } = kase,
    want = linesOf(dry)
  linesOf(wet).forEach((line, i) => {
    const [got, stood] = [line, want[i]!].map((of) => edgeOf((k) => of[k]!, of.length)),
      point = [i ? 0 : BAR.at, 0.01, i ? BAR.at : 0],
      stands = stood! + shiftOf(kase, index, point)[i]!
    if (Math.abs(got! - stands) > (index === 1 ? TOLERANCE.edge : TOLERANCE.bent))
      failures.push(`${wet.name}: the edge ${i} stands at ${got}, not ${stands}`)
    const off = maxOf(line.flatMap((rgb, k) => rgb.map((c, j) => Math.abs(c - want[i]![k]![j]!))))
    if (index === 1 && factor === 1 && off > TOLERANCE.levels)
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

/** What the pebbles of `wet`, of the case `kase`, fail of the dry ones moved as the water bends them, one line each. */
function pebbleFailures(wet: Shown, dry: Shown, kase: ClearWaterCase) {
  return PEBBLES.flatMap(({ at }, channel) => {
    const [got, stood] = [wet, dry].map((of) => pebbleOf(of, channel)),
      shift = shiftOf(kase, kase.index, at),
      want = stood!.at.map((c, i) => c + shift[i]!)
    assert.ok(stood!.light > 50, 'the dry pebble is seen')
    const off = length2(got!.at[0]! - want[0]!, got!.at[1]! - want[1]!)
    const whole = Math.abs(got!.light / stood!.light - 1) < 0.25
    return whole && off <= (kase.index === 1 ? TOLERANCE.pebble : TOLERANCE.bent)
      ? []
      : [`${wet.name}: the pebble ${channel} is ${JSON.stringify(got)}, not at ${want}`]
  })
}

test("still, clear water shows its bed where Snell's law puts it, at both downsamples of the copy", async () => {
  const result = (await soundPageProof(
    resolve(import.meta.dirname, 'clearWaterPage.ts'),
    'clearWater',
    'run',
  )) as Result
  const { dry = [], wet = [] } = result
  assert.deepEqual([dry.length, wet.length], [DRY.length, CASES.length])
  for (const { name, failed, errors } of [...dry, ...wet])
    assert.deepEqual([failed ?? null, errors], [null, []], name)
  const failures = CASES.flatMap((kase, i) => {
    const { scene, scale, flat } = kase
    const bare =
        dry[DRY.findIndex((of) => of.scene === scene && of.scale === scale && of.flat === flat)]!,
      seen = wet[i]!
    assert.ok(seen.passes.length, `${seen.name}: the water is drawn`)
    return (scene === 'edges' ? edgeFailures : pebbleFailures)(seen, bare, kase)
  })
  assert.deepEqual(failures, [])
})
