// A translucent surface the waves carry is drawn where an opaque one is
// (`deformation/blendedRows.ts`): a blended cluster takes no row of the visible list, so its
// results are deformed from rows of their own, or all its vertices read zero and it vanishes.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/waved-translucent.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { run } from './wavedTranslucentPage.ts'

type Result = PageProofResult & Awaited<ReturnType<typeof run>>

test('a translucent sheet the waves carry covers what an opaque one does', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'wavedTranslucentPage.ts'),
    'wavedTranslucent',
  )) as Result
  assertSoundProof(result)
  assert.ok(result.opaque > 0.1, `the opaque sheet covers ${result.opaque}`)
  assert.ok(result.rest > 0.1, `the sheet at rest covers ${result.rest}`)
  assert.ok(
    Math.abs(result.translucent - result.opaque) < 0.02,
    `translucent ${result.translucent}, opaque ${result.opaque}`,
  )
})
