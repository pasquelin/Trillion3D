// The shading analysis on its grid, in the real engine (`analysisGridPage.ts`): the temporal proof's
// scene through a fixed sequence of images — still, a pan, the tile moved —, its analysis on the
// render texels (the thin geometry detection on, the step 1) and on the grid of 2×2 (the step 2).
// - The step 1 is deterministic: two runs give the same digest of every image. Its digests are
//   printed (`step 1 digests`): the same sequence run at another commit prints its own, which
//   compares the two chains to the bit on the render texels (the lot's A/B, run in one worktree).
// - On the still scene under a slow pan, where the history lies inside its neighbourhood's box —
//   the step 1 keeps it whole there and all around in every image of the pan —, the step 2 keeps
//   it too in every image (the `taa-rejection` view, white where the history is kept whole, its
//   least over the pan). Around what the step 1 rejects, the grid's texel of 2×2 and its bilinear
//   read widen the rejection by design: not read there. Within `REACH` of the image's edge, where
//   the neighbourhood is held inside the image and narrows the box, either step rejects now and
//   then, each at its own places (printed: the pixels each rejects in some image): not read there.
// - A held view encodes no pass, at either step.
//
//   node bench/dawn/proofs.ts tests/gpu/taa/analysis-grid.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, assertSoundProof } from '../../kit/device/enginePageProof.ts'
import { VIEWPORT } from '../../kit/device/sharedSceneProof.ts'

type Sequence = { digests: string[]; held: boolean; heldPasses: string[] }
type Result = Awaited<ReturnType<typeof runPageProof>> & {
  fine: Sequence
  fineAgain: Sequence
  grid: Sequence
  fineRejection: number[]
  gridRejection: number[]
}

/** A pixel the rejection view shows white: the history kept whole. */
const KEPT = 250
/** The rejection view's grey at pixel `i` of `pixels`: the least of its channels, each rounded. */
const keptAt = (pixels: number[], i: number) =>
  Math.min(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2])
/** How far around a rejected pixel the grid may widen the rejection, in display pixels: two grid
 *  texels of two render texels, a render texel two display pixels at most. */
const REACH = 8

/** Whether the rejection view `pixels` shows a pixel not kept within `REACH` of `(x, y)`. */
function nearRejected(pixels: number[], x: number, y: number, width: number, height: number) {
  for (let dy = -REACH; dy <= REACH; dy++)
    for (let dx = -REACH; dx <= REACH; dx++) {
      const px = x + dx,
        py = y + dy
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      if (keptAt(pixels, py * width + px) < KEPT) return true
    }
  return false
}

test('the analysis on its grid: the step 1 to the bit, the history kept under a pan, a held view idle', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'analysisGridPage.ts'),
    'analysisGrid',
    'run',
  )) as Result
  assertSoundProof(result)
  const { fine, fineAgain, grid } = result
  assert.equal(fine.digests.length, 64)
  assert.deepEqual(fine.digests, fineAgain.digests, 'the step 1 twice: another image')
  console.log(`step 1 digests: ${fine.digests.join(' ')}`)
  console.log(`step 2 digests: ${grid.digests.join(' ')}`)
  // The grid changes the image: its digests are not the render texels'.
  assert.notDeepEqual(grid.digests, fine.digests)
  for (const [name, run] of Object.entries({ fine, grid })) {
    assert.ok(run.held, `${name}: never held`)
    assert.deepEqual(run.heldPasses, [], `${name}: a held view encodes ${run.heldPasses}`)
  }
  // Where the step 1 keeps the history whole all around, the step 2 keeps it too.
  const [width, height] = VIEWPORT
  const { fineRejection: one, gridRejection: two } = result
  let keptByOne = 0
  const lost: string[] = []
  const rgb = (pixels: number[], i: number) => pixels.slice(i * 4, i * 4 + 3).join('/')
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y) < REACH
      if (edge || nearRejected(one, x, y, width, height)) continue
      keptByOne++
      if (keptAt(two, i) < KEPT) lost.push(`${x},${y} ${rgb(one, i)} → ${rgb(two, i)}`)
    }
  const below = (pixels: number[]) =>
    Array.from({ length: width * height }, (_, i) => keptAt(pixels, i) < KEPT).filter(Boolean)
      .length
  console.log(
    `rejection view: ${below(one)} and ${below(two)} pixels not kept whole in some image by the steps 1 and 2; ` +
      `${keptByOne} kept all around by the step 1, ${lost.length} lost by the 2: ${lost.slice(0, 40).join('; ')}`,
  )
  const lostByTwo = lost.length
  assert.ok(keptByOne > (width * height) / 4, `the step 1 keeps ${keptByOne} pixels only`)
  assert.equal(lostByTwo, 0, `the step 2 rejects ${lostByTwo} pixels the step 1 keeps`)
})
