// The surface cache's held answers draw what the walk of every placement and every card draws, on the engine as it
// draws: the same world and the same frames — the eye crossing a field of boxes far enough for verdicts and card
// levels to turn, placements and cards waiting for room, a box moved, the sun changed, then a still eye — drawn as
// the cache runs, holding its answers while the eyes travel within them, and walking everything at each image
// (`cacheWalkPage.ts`). A second run as the cache runs is the witness: it decides one history and draws one atlas,
// to the pixel, which the full walk must draw too; the scene's images are not one history run to run while the eye
// moves — the screen's light is traced from the image before —, so where the witness's lies within the house's
// bounds of that noise (`assertApart`), the full walk's must too, the still frames among them. The order and the
// identity of each decision are the unit oracle's (`cacheWalk.test.ts`): code both walks share is proved there.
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
import { assertApart, type Apart } from '../world/appendCases.ts'
import type { run } from './cacheWalkPage.ts'

/** Whether `apart` lies within the house's bounds of the noise (`assertApart`). */
function within(apart: Apart) {
  try {
    assertApart(apart)
    return true
  } catch {
    return false
  }
}

test('the held answers of the surface cache draw what the walk of every card draws, at every frame', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'cacheWalkPage.ts'),
    'cacheWalk',
    'run',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { settled, frames, checked, still, distinct, distinctAtlases, distinctDecisions } = result
  const { again, full } = result
  const shown = (apart: Apart[]) =>
    apart.map(({ diff, window }) =>
      'pixels' in diff
        ? [diff.pixels, diff.maxChannel, diff.p999Channel, +window.shift.toFixed(2)]
        : diff,
    )
  console.log(
    JSON.stringify({
      settled,
      frames,
      checked,
      distinct,
      distinctAtlases,
      distinctDecisions,
      again: { ...again, images: shown(again.images) },
      full: { ...full, images: shown(full.images) },
    }),
  )
  assert.deepEqual(settled, [true, true, true], 'each run settles before the script')
  assert.equal(again.atlas, -1, 'the witness draws the atlas of the held answers, to the pixel')
  assert.equal(full.atlas, -1, 'the full walk draws it too, at every checked frame')
  let compared = 0
  for (let at = 0; at < checked; at++) {
    if (at >= still) assertApart(again.images[at])
    if (!within(again.images[at])) continue
    compared++
    assertApart(full.images[at])
  }
  assert.ok(compared >= checked - still, `${compared} images within the witness's spread`)
  assert.equal(again.decided, -1, 'the script decides one history: two runs of it decide the same')
  assert.equal(
    full.decided,
    -1,
    'the held answers decide what the full walk decides, at every frame',
  )
  assert.ok(
    distinctDecisions >= frames / 4,
    `the cache decides anew as the world moves: ${distinctDecisions}`,
  )
  assert.ok(
    distinctAtlases >= checked / 2,
    `the atlas fills as the world moves: ${distinctAtlases} views`,
  )
  assert.ok(distinct >= checked / 2, `the world moves while it is read: ${distinct} images`)
})
