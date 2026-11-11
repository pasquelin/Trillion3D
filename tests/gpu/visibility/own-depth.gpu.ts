// On a device without the 64-bit atomic maximum, the hardware raster writes its identifiers and the scene's depth itself. A slot of
// coplanar layer 0 draws with the stage whose depth is the rasterizer's own (`VIS_OWN_DEPTH_FRAGMENT`, no depth output, so the GPU
// rejects a hidden fragment before it runs): the opaque slots always, the cutout ones where no surface of the module moves its depth.
// The other slots — coplanar layers above 0, and the cutout slots of a module with a `pixelDepthOffset` — write their depth key.
// Proved on a posed world with overdraw, a cutout sheet and the edges of a box as lines (layer 1), without and with a sheet whose
// graph pushes its depth (`ownDepthPage.ts`): each drawn with the own-depth stages made and with none made (`ownDepthStages`), the
// hardware raster's identifiers, the scene's depth and the merged visibility are the same words, pixel for pixel — as two worlds of
// one case are, the witness. The distinct identifiers are printed: an image of few would prove little.
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/own-depth.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { OwnDepthCase, OwnDepthReading } from './ownDepthPage.ts'

/** The worlds: without the pushed sheet, then with it, each with no own-depth stage made, then with them; then the first again, the
 *  witness that two worlds of one case draw the same words. */
const WORLDS: OwnDepthCase[] = [
  { offset: false, kept: true },
  { offset: false, kept: false },
  { offset: true, kept: true },
  { offset: true, kept: false },
  { offset: false, kept: true },
]
/** The fewest distinct identifiers the hardware raster must write: the wall's two triangles, the boxes' faces it sees, the cutout's
 *  and the pushed sheet's, the lines' segments. */
const LEAST_IDS = 12

/** The pixels where `a` and `b` differ, and the first few of them. */
function differing(a: readonly number[], b: readonly number[], width: number) {
  const at: string[] = []
  let count = 0
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i] && count++ < 4)
      at.push(`(${i % width},${Math.floor(i / width)}) ${a[i]} ≠ ${b[i]}`)
  return { count, at }
}

/** Whether the identifiers `a` and `b` name the same triangles under a one-to-one renaming of their rows (a row is the cluster's
 *  place in the list of visible clusters, which the cull's appends order): what an unequal pair still shares. */
function sameUpToRows(a: readonly number[], b: readonly number[]) {
  const there = new Map<number, number>(),
    back = new Map<number, number>()
  for (let i = 0; i < a.length; i++) {
    if ((a[i] & 0xff) !== (b[i] & 0xff) || (a[i] === 0) !== (b[i] === 0)) return false
    const [ra, rb] = [a[i] >>> 8, b[i] >>> 8]
    if ((there.get(ra) ?? rb) !== rb || (back.get(rb) ?? ra) !== ra) return false
    there.set(ra, rb)
    back.set(rb, ra)
  }
  return true
}

/** The distinct non-zero words of `words`. */
const distinct = (words: readonly number[]) => new Set(words.filter((w) => w !== 0)).size

test('the layer-0 slots drawn without a depth output leave the identifiers, the depth and the visibility word for word', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'ownDepthPage.ts'),
    'visibilityOwnDepth',
  )) as typeof import('./ownDepthPage.ts')
  const errors: string[] = []
  const readings: OwnDepthReading[] = await runOnDawn(page.run, WORLDS, errors)
  assert.deepEqual(errors, [])
  readings.forEach((reading, k) => {
    assert.deepEqual(reading.errors, [], `world ${k}: the devices raised errors`)
    assert.equal(reading.wide, false, `world ${k}: the device has the 64-bit word`)
  })
  const [plainKept, plainDropped, offsetKept, offsetDropped, plainAgain] = readings
  const pairs = [
    ['without the pushed sheet', plainKept, plainDropped],
    ['with the pushed sheet', offsetKept, offsetDropped],
    ['two worlds without own-depth stages', plainKept, plainAgain],
  ] as const
  const compared = pairs.map(([name, a, b]) => {
    const targets = (['ids', 'depth', 'visibility'] as const).map((target) => ({
      target,
      ...differing(a[target], b[target], a.size[0]),
    }))
    console.log(
      JSON.stringify({
        pair: name,
        size: a.size,
        distinctHardwareIds: distinct(a.ids),
        distinctVisibilityIds: distinct(a.visibility),
        hardwarePixels: a.ids.filter((w) => w !== 0).length,
        depths: new Set(a.depth).size,
        ownDepth: b.ownDepth,
        differing: Object.fromEntries(targets.map(({ target, count }) => [target, count])),
        idsUpToRows: sameUpToRows(a.ids, b.ids),
      }),
    )
    return { name, a, b, targets }
  })
  // The own-depth stages are made where they should be, and only there.
  for (const kept of [plainKept, offsetKept, plainAgain])
    assert.deepEqual(kept.ownDepth, { opaque: 0, cutout: 0 })
  assert.ok(
    plainDropped.ownDepth.opaque > 0 && plainDropped.ownDepth.cutout > 0,
    JSON.stringify(plainDropped.ownDepth),
  )
  assert.ok(offsetDropped.ownDepth.opaque > 0, JSON.stringify(offsetDropped.ownDepth))
  for (const { name, a, b, targets } of compared) {
    const ids = distinct(a.ids)
    assert.ok(ids >= LEAST_IDS, `${name}: ${ids} distinct identifiers from the hardware raster`)
    assert.deepEqual(a.size, b.size)
    for (const { target, count, at } of targets)
      assert.equal(count, 0, `${name}: the ${target} differ on ${count} pixels: ${at.join('; ')}`)
  }
})
