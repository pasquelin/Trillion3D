// The surface cache's held answers decide what the full walk decides, on the engine as it draws: the same world and
// the same frames — the eye crossing a field of boxes far enough for verdicts and card levels to turn, placements
// waiting for their captures, a box moved, the sun changed, then a still eye — drawn as the cache runs, holding its
// answers while the eyes travel within them, and walking every placement and asking about every card at each image,
// decide the same placements, mesh cards, waiting cards and captured pages at every frame (`cacheWalkPage.ts`). A
// second run as the cache runs is the witness that the script decides one history; the count of distinct decisions
// and images, that the world moved while it was read. The images themselves are not one history run to run — two
// runs of the same code, deciding the same at every frame, part from their first settled image by a few steps of a
// channel —: the full walk's lie no farther from the held answers' than the witness's do.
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
import type { run } from './cacheWalkPage.ts'

test('the held answers of the surface cache decide what the full walk decides, at every frame', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'cacheWalkPage.ts'),
    'cacheWalk',
    'run',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { settled, frames, checked, distinct, distinctDecisions, again, full } = result
  console.log(
    JSON.stringify({ settled, frames, checked, distinct, distinctDecisions, again, full }),
  )
  assert.deepEqual(settled, [true, true, true], 'each run settles before the script')
  assert.equal(again.decided, -1, 'the script decides one history: two runs of it decide the same')
  assert.ok(
    distinctDecisions >= frames / 4,
    `the cache decides anew as the world moves: ${distinctDecisions}`,
  )
  assert.ok(distinct >= checked / 2, `the world moves while it is read: ${distinct} images`)
  assert.equal(
    full.decided,
    -1,
    'the held answers decide what the full walk decides, at every frame',
  )
})
