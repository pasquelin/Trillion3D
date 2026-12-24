// The thin water's passes over the tiles it covers draw the image its whole copies of the scene draw, to the last bit of the
// display (`waterTilesPage.ts`): a puddle, water past the edge of the image and over all of it, a post at the edge of a tile, a wall
// that hides part of the water, a quay as high as it, one water over another, and the settings of the bent ray.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { CASES } from './waterTilesCases.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** A picture, and how many passes copied or laid its water's scene for each that shaded the water. */
type Picture = Shown & { copies: number }

/** The pixels of `a` that are not those of `b`, the most a channel moves, and the first of them. */
function apart(a: Shown, b: Shown) {
  const [width, height] = a.canvas!
  let pixels = 0,
    most = 0,
    first: number[] | undefined
  for (let i = 0; i < a.pixels!.length; i += 4) {
    let off = 0
    for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(a.pixels![i + c]! - b.pixels![i + c]!))
    if (!off) continue
    pixels++
    most = Math.max(most, off)
    first ??= [(i / 4) % width!, height! - 1 - Math.floor(i / 4 / width!)]
  }
  return { pixels, most, first }
}

test('thin water drawn over its tiles shows what it shows over whole copies of the scene', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterTilesPage.ts'),
    'waterTiles',
  )) as PageProofResult & { images?: Picture[] }
  const names = Object.keys(CASES)
  assert.equal(images.length, 3 * names.length)
  const failures: string[] = []
  names.forEach((name, i) => {
    const [tiled, whole, again] = images.slice(3 * i, 3 * i + 3) as [Picture, Picture, Picture]
    for (const { failed, errors } of [tiled, whole, again])
      assert.deepEqual([failed ?? null, errors], [null, []], name)
    // The scene's depth, the water's colour and its depth laid on the tiles; the scene's colour and its depth copied.
    if (tiled.copies !== 3 || whole.copies !== 2)
      failures.push(`${name}: ${tiled.copies} and ${whole.copies} passes, not three then two`)
    const [moved, alone] = [apart(tiled, whole), apart(whole, again)]
    console.log(JSON.stringify({ name, moved, alone }))
    const step = CASES[name]!.reflected ? 1 : 0
    if (alone.most > step)
      failures.push(`${name}: two runs of whole copies differ: ${JSON.stringify(alone)}`)
    if (moved.most > step) failures.push(`${name}: ${JSON.stringify(moved)}`)
  })
  assert.deepEqual(failures, [])
})
