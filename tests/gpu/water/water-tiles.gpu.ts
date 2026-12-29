// The thin water's passes over the tiles it covers draw the image its whole copies of the scene draw, as near as two pictures drawn
// one way are (`waterTilesPage.ts`): a puddle, water past the edge of the image and over all of it, a post at the edge of a tile, a wall
// that hides part of the water, a quay as high as it, one water over another, the sky behind the water under its fogs, and the settings of the bent ray.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { CANVAS, CASES } from './waterTilesCases.ts'
import type { Picture } from './waterTilesPage.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** What two pictures of one world drawn one way may be apart by themselves: a step of the display, where the light falls on the
 *  middle of one, over a ten-thousandth of the image. The two ways are held to it. */
const STEP = 1
const SHARE = 1e-4

/** The pixels of `a` that are not those of `b`, the most a channel moves, and the first of them from the top left corner. */
function apart({ pixels: a }: Picture, { pixels: b }: Picture) {
  const [width, height] = CANVAS
  let pixels = 0,
    most = 0,
    first: number[] | undefined
  for (let i = 0; i < a.length; i += 4) {
    let off = 0
    for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(a[i + c]! - b[i + c]!))
    if (!off) continue
    pixels++
    most = Math.max(most, off)
    first ??= [(i / 4) % width, height - 1 - Math.floor(i / 4 / width)]
  }
  return { pixels, most, first }
}

test('thin water drawn over its tiles shows what it shows over whole copies of the scene', async () => {
  const { cases = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterTilesPage.ts'),
    'waterTiles',
  )) as PageProofResult & { cases?: (Shown & { pictures: Picture[] })[] }
  assert.deepEqual(
    cases.map(({ name }) => name),
    Object.keys(CASES),
  )
  const failures: string[] = []
  for (const { name, failed, errors, pictures } of cases) {
    assert.deepEqual([failed ?? null, errors], [null, []], name)
    const [, whole, tiled, wholeAgain, tiledAgain] = pictures as Picture[]
    // The scene's depth, the water's colour and its depth laid on the tiles, and under a sky the scene kept there and its fog laid; the
    // scene's colour and its depth copied.
    const copies = pictures.map((picture) => picture.copies),
      { sky, wide } = CASES[name]!,
      laid = wide ? 2 : sky ? 5 : 3
    // Of water over most of the view both ways copy the scene. The sky lands between two images of the first picture.
    if (sky) copies.shift()
    else assert.equal(copies.shift(), laid, name)
    if (copies.join() !== `2,${laid},2,${laid}`)
      failures.push(`${name}: ${copies} passes, not ${laid} then two`)
    // Each picture against the next, then against the next of its own way.
    const moved = [
        apart(whole!, tiled!),
        apart(tiled!, wholeAgain!),
        apart(wholeAgain!, tiledAgain!),
      ],
      alone = [apart(whole!, wholeAgain!), apart(tiled!, tiledAgain!)]
    console.log(JSON.stringify({ name, moved, alone }))
    for (const { pixels, most, first } of [...moved, ...alone])
      if (most > STEP || pixels > SHARE * CANVAS[0] * CANVAS[1])
        failures.push(`${name}: ${pixels} pixels by ${most} at most, from ${first}`)
  }
  assert.deepEqual(failures, [])
})
