// #1612: the guides' ground grid on the GPU (`guideGridPage.ts`), a floor and a cube at its middle
// seen aslant and grazing the floor: the grid draws on the floor, the cube in front of it hides it,
// a still view holds, and the grid's GPU time, its pass and the whole image against the image
// without it, taken in turn. Its laws — moiré, flicker, the haze, the widths — are the program's,
// measured on generated views (`packages/sdk-browser/src/modules/guides/guideGridLaw.test.ts`).
// With `TRILLION3D_GRID_SHOTS` naming a folder, each view's images are written there as PNG.
//
//   node bench/dawn/proofs.ts tests/gpu/world/guide-grid.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { runPageOnDawn } from '../../kit/device/onDawn.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import type { ViewName, ViewReading } from './guideGridPage.ts'

type Page = typeof import('./guideGridPage.ts')
const PAGE = resolve(import.meta.dirname, 'guideGridPage.ts')

/** Pixels of `a` and `b`, images of `width` by `height`, whose colour differs by more than a
 *  level, within `radius` of `at` (none: the whole image). */
function differing(
  a: Uint8Array,
  b: Uint8Array,
  [WIDTH, HEIGHT]: [number, number],
  at?: [number, number],
  radius = 6,
) {
  let count = 0
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      if (at && (Math.abs(x - at[0]) > radius || Math.abs(y - at[1]) > radius)) continue
      const i = (y * WIDTH + x) * 4
      if (channelDifference(a, b, i) > 1) count++
    }
  return count
}

test('the grid draws on the floor, the cube in front of it hides it, at every view, still and moving', async () => {
  const readings = (await runPageOnDawn(
    PAGE,
    'guideGrid',
    (page: Page) => page.views(),
    undefined,
  )) as Record<ViewName, ViewReading>
  const shots = process.env.TRILLION3D_GRID_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  for (const [name, r] of Object.entries(readings)) {
    const [WIDTH, HEIGHT] = r.size
    const drawn = differing(r.shown, r.hidden, r.size)
    const onCube = differing(r.shown, r.hidden, r.size, r.cube)
    console.log(JSON.stringify({ view: name, drawn, onCube, cube: r.cube }))
    if (shots)
      for (const kind of ['shown', 'hidden', 'slow', 'fast'] as const)
        writeFileSync(join(shots, `${name}-${kind}.png`), encodePng(WIDTH, HEIGHT, r[kind], true))
    assert.ok(drawn > (WIDTH * HEIGHT) / 50, `${name}: the grid drawn on ${drawn} pixels`)
    assert.equal(onCube, 0, `${name}: the cube hides the grid`)
  }
})

test('the grid’s GPU time: its pass, and the image against the image without it, in turn', async () => {
  const timed = await runPageOnDawn(
    PAGE,
    'guideGrid',
    (page: Page) => page.timing({ rounds: 5, frames: 48 }),
    undefined,
  )
  console.log(JSON.stringify(timed))
  assert.equal(timed.gridPassMs.length, 5)
  assert.ok(
    timed.gridPassMs.every((ms) => Number.isFinite(ms)),
    'its pass timed',
  )
})
