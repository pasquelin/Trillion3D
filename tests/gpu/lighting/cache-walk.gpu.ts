// The surface cache's held answers draw the images of the full walk: the same world and the same frames — the eye
// crossing a field of boxes far enough for verdicts and card levels to turn, placements waiting for their captures, a
// box moved, the sun changed, then a still eye — drawn as the cache runs, holding its answers while the eyes travel
// within them, and walking every placement and asking about every card at each image, give the same image bit for
// bit at every checked frame (`cacheWalkPage.ts`). A second run as the cache runs is the witness that the script
// draws one history; the count of distinct images, that the world moved while it was read.
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/cache-walk.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

type Run = { digests: string[]; held: number }

test('the held answers of the surface cache draw the full walk’s images, bit for bit', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'cacheWalkPage.ts'),
    'cacheWalk',
    'run',
  )) as PageProofResult & { held: Run; again: Run; full: Run }
  assertSoundProof(result)
  const { held, again, full } = result
  const distinct = new Set(held.digests).size
  const apart = (a: Run, b: Run) =>
    a.digests.filter((digest, at) => digest !== b.digests[at]).length
  console.log(
    JSON.stringify({
      frames: held.digests.length,
      distinct,
      heldFrames: [held.held, again.held, full.held],
      againApart: apart(held, again),
      fullApart: apart(held, full),
    }),
  )
  assert.equal(apart(held, again), 0, 'the script draws one history: two runs of it are one')
  assert.ok(
    distinct >= held.digests.length / 2,
    `the world moves while it is read: ${distinct} images`,
  )
  assert.deepEqual(full.digests, held.digests, 'the held answers draw the full walk’s images')
})
