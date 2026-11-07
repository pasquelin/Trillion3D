// A loaded model's box is the box of what it holds, whatever its cells stream by (`modelBoundsPage.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/world/model-bounds.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

test('a cube centred on its origin reads its whole box, not the part of it its cell holds', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'modelBoundsPage.ts'),
    'modelBounds',
    'run',
  )) as PageProofResult & { low: number[]; high: number[] }
  assertSoundProof(result)
  const { low, high } = result
  console.log(JSON.stringify({ low, high }))
  assert.deepEqual(low, [-1, -1, -1])
  assert.deepEqual(high, [1, 1, 1])
})
