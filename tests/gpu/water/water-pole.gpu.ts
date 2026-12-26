// A pole planted in still thin water is shown once (`plantedPage.ts`): what stands above the water is drawn where it is dry and
// nowhere in the water beside it, and what stands under it makes one stretch on each row of the image, bent at the waterline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { CANVAS } from './plantedCases.ts'
import { pixelOf } from './shownWater.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** The channels of the pole's parts, above the water and under it, and the display level past which a pixel shows one: the bed's
 *  light is under 64. */
const ABOVE = 2
const UNDER = 1
const SHOWN = 128

const shows = (image: Shown, x: number, y: number, part: number) => {
  const pixel = pixelOf(image, x, y)
  return pixel[part]! > SHOWN && pixel[3 - part]! < SHOWN
}

/** The stretches of the row `y` that show the part `part`, by their first column. */
function stretches(image: Shown, y: number, part: number) {
  const from: number[] = []
  for (let x = 1; x < CANVAS[0]; x++)
    if (shows(image, x, y, part) && !shows(image, x - 1, y, part)) from.push(x)
  return from
}

/** The colours of the row `y` about the stretches that start at `from`, dry then wet: what a red row is read by. */
const rowOf = (images: readonly Shown[], y: number, from: readonly number[]) =>
  images.map((image, i) => {
    const columns = Array.from({ length: from.at(-1)! - from[0]! + 6 }, (_, k) => from[0]! - 2 + k)
    const inside = columns.filter((x) => x >= 0 && x < CANVAS[0])
    return `${i ? 'wet' : 'dry'} ${inside.map((x) => pixelOf(image, x, y).join('/')).join(' ')}`
  })

test('a pole planted in thin water is shown once, its upper part never copied in the water', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'plantedPage.ts'),
    'planted',
    'planted',
  )) as PageProofResult & { images?: Shown[] }
  assert.equal(images.length, 2)
  for (const { name, failed, errors } of images)
    assert.deepEqual([failed ?? null, errors], [null, []], name)
  const [dry, wet] = images as [Shown, Shown]
  assert.ok(wet.passes.length, 'the water is drawn')

  const failures: string[] = []
  let rows = 0
  for (let y = 0; y < CANVAS[1]; y++) {
    for (let x = 1; x < CANVAS[0] - 1; x++)
      if (shows(wet, x, y, ABOVE) && ![-1, 0, 1].some((k) => shows(dry, x + k, y, ABOVE)))
        failures.push(`(${x}, ${y}) copies the part above the water`)
    const under = stretches(wet, y, UNDER)
    if (under.length) rows++
    if (under.length > 1)
      failures.push(
        `row ${y} shows the part under the water at ${under}: ${rowOf([dry, wet], y, under).join('; ')}`,
      )
  }
  assert.ok(rows > 10, `the part under the water is seen on ${rows} rows`)
  assert.deepEqual(failures, [])
})
