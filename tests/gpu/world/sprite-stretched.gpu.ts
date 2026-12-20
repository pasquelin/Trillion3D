// #263: a sprite stretched to `scale(10, 10, 1)` and seen edge-on of its own plane is drawn wherever
// its quad, turned to the camera, is in view (`spriteStretchedPage.ts`): its bounds grow by how far
// its quad turns at its world's scale (`spriteTurnReach`), so no cut culls it by the box of its
// plane, which lies outside the view.
//
//   node bench/dawn/proofs.ts tests/gpu/world/sprite-stretched.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

test('a stretched sprite seen edge-on of its plane is drawn where its turned quad is in view', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'spriteStretchedPage.ts'),
    'spriteStretched',
  )) as PageProofResult & { centre: number[] }
  assertSoundProof(result)
  const [r, g, b] = result.centre
  assert.ok(r! > 200 && g! > 200 && b! > 200, `the sprite's white at the centre: ${result.centre}`)
})
