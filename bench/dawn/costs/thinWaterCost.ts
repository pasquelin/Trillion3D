// What thin water costs the WebGPU engine, pass by pass: a rough bed under water, with an object planted in it, the water on a sixteenth,
// a quarter and the whole of the view, behind the camera, and not there at all, which is the floor. Every pass of a timed image is kept;
// the card times about one image in two, so a round holds about half of `--images`. The ripples' images are made before the first;
// the page is `tests/gpu/water/thinWaterCostPage.ts`. Two series of the same engine, each a world of its own, say how far to trust it.
//
//   node bench/dawn/costs/thinWaterCost.ts [--width 1920] [--height 1080] [--series 2]
//        [--rounds 4] [--warmup 20] [--images 40]
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { quantileOf, sum } from '../../../packages/math/src/scalar/quantile.ts'
import { loadPage, runOnDawn } from '../../../tests/kit/device/onDawn.ts'
import { WATER_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import type { run, TimedImage } from '../../../tests/gpu/water/thinWaterCostPage.ts'

type Taken = Pick<Awaited<ReturnType<typeof run>>['taken'][number], 'name' | 'images'>

declare global {
  var thinWaterCost: { run: typeof run }
}

const COUNTS = { width: 1920, height: 1080, series: 2, rounds: 4, warmup: 20, images: 40 }

/** The measure's counts, read from the command line and checked; an unknown flag is refused. */
export function thinWaterCostOptions(args: string[]) {
  const names = Object.keys(COUNTS) as (keyof typeof COUNTS)[]
  const { values } = parseArgs({
    args,
    options: Object.fromEntries(names.map((name) => [name, { type: 'string' as const }])),
  })
  const read = { ...COUNTS }
  for (const name of names) {
    if (values[name] !== undefined) read[name] = Number(values[name])
    assert.ok(Number.isInteger(read[name]) && read[name] > 0, `--${name} takes a positive integer`)
  }
  const { width, height, series, ...rest } = read
  return { series, page: { size: [width, height] as [number, number], ...rest } }
}

/** The tenth percentile, nearest rank: the time the machine's other work did not lengthen. Of the times read alone (not NaN), and NaN
 *  where fewer than half of them were: a few times read tell nothing of the rest. */
export function calmest(values: readonly number[]) {
  const read = values.filter((value) => !Number.isNaN(value))
  return read.length * 2 < values.length ? NaN : (quantileOf(read, 0.1) ?? NaN)
}

/** The rows beside the passes: the whole image, and what of it no pass of the engine names (its copies among it). */
export const IMAGE = 'whole image',
  UNNAMED = 'no pass'

/** The end of the row of a pass's whole span, where the device runs part of it beside a pass submitted before. */
export const SPAN = ' (span)'

/** The calmest time of each pass in each case, 0 where a tenth of the case's images or more run it not, with the whole image and its
 *  unnamed part. A water pass has a second row, its span, as has any pass with a share of 0 where its span is not: the device may run
 *  it whole beside another, which leaves it no share of the image. A pass most images of a case did not tell the time of is NaN there, `null`
 *  once printed (`unreadTable`), and its time counts in what no pass names. */
export function costTable(taken: readonly Taken[]) {
  const cases = new Map<Taken['name'], TimedImage[]>(),
    labels = new Set<string>(),
    table: Record<string, Record<string, number>> = {}
  for (const { name, images } of taken) {
    cases.set(name, [...(cases.get(name) ?? []), ...images])
    for (const { passes } of images) for (const label of Object.keys(passes)) labels.add(label)
  }
  for (const [name, images] of cases) assert.ok(images.length, `${name}: no image was timed`)
  const row = (label: string, time: (image: TimedImage) => number) => {
    table[label] = Object.fromEntries(
      [...cases].map(([name, images]) => [name, calmest(images.map(time))]),
    )
  }
  row(IMAGE, ({ imageMs }) => imageMs)
  for (const label of labels) {
    row(label, ({ passes }) => passes[label] ?? 0)
    const span = ({ spans }: TimedImage) => spans[label] ?? 0,
      hidden = [...cases].some(
        ([name, images]) => !table[label]![name] && calmest(images.map(span)) > 0,
      )
    if (hidden || label.startsWith(WATER_PASS)) row(label + SPAN, span)
  }
  row(
    UNNAMED,
    ({ imageMs, passes }) =>
      imageMs - sum(Object.values(passes).filter((time) => !Number.isNaN(time))),
  )
  return table
}

/** How many images of each case did not tell the time of each pass, the passes always read left out. The whole image and its unnamed part
 *  count every such image: its span is that of the passes read, a lower bound. */
export function unreadTable(taken: readonly Taken[]) {
  const table: Record<string, Record<string, number>> = {}
  const count = (label: string, name: string) => {
    const row = (table[label] ??= {})
    row[name] = (row[name] ?? 0) + 1
  }
  for (const { name, images } of taken)
    for (const { passes } of images) {
      const unread = Object.keys(passes).filter((label) => Number.isNaN(passes[label]))
      for (const label of unread) count(label, name)
      if (unread.length) for (const label of [IMAGE, UNNAMED]) count(label, name)
    }
  return table
}

async function main() {
  const { series, page } = thinWaterCostOptions(process.argv.slice(2))
  await loadPage(
    resolve(import.meta.dirname, '../../../tests/gpu/water/thinWaterCostPage.ts'),
    'thinWaterCost',
  )
  for (let one = 0; one < series; one++) {
    const { taken, drawn, errors } = await runOnDawn((o) => globalThis.thinWaterCost.run(o), page)
    assert.deepEqual(errors, [], 'no GPU error')
    assert.deepEqual(drawn, page.size, 'every pixel of the display is drawn')
    // Round by round: a round played at another clock of the card shows in its whole image.
    for (const { round, name, images } of taken)
      console.log(
        `series ${one} round ${round} ${name}: ${images.length} images, ${calmest(images.map(({ imageMs }) => imageMs)).toFixed(3)} ms`,
      )
    console.log(
      JSON.stringify({
        series: one,
        size: page.size,
        table: costTable(taken),
        unread: unreadTable(taken),
      }),
    )
  }
}

if (import.meta.main) await main()
