// A transmissive surface whose geometry has no texture coordinates is drawn, opened with the world
// or joining it, and the image keeps what lies behind it. A pictured glass joining a session that
// wore no picture turned the texture feedback on while the water pass was granted: the pass kept
// the pipelines of the variant without it, the device was lost and the whole image went
// (`followFeedback`, `../../../packages/sdk-browser/src/blend/growth.ts`).
//
// The line it prints says, for each glass, where the joined image differs from the fresh open's and
// what separates the causes (`Readings`, `glassNoUvPage.ts`): a pair that differs while two fresh
// worlds (`again`) agree is the join's; one whose difference goes with the bounced light off
// (`unbounced`) is the bounce's; one that stays with it off, the join's own where `againUnbounced`
// agrees, on the glass or not (`onGlass`), or a noise of any two worlds where it does not.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/glass-no-uv.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Readings } from './glassNoUvPage.ts'

test('a glass without texture coordinates is drawn, opened with the world or joining it', async () => {
  const page = resolve(import.meta.dirname, 'glassNoUvPage.ts')
  const result = (await runPageProof(page, 'glassNoUv')) as PageProofResult & {
    shares?: Record<string, number>
    readings?: Record<string, Readings>
  }
  console.log(JSON.stringify({ shares: result.shares, readings: result.readings }))
  assertSoundProof(result)
  const shares = result.shares!
  for (const kind of ['ball', 'pictured ball', 'model']) {
    assert.ok(shares[kind] > 0.02, `${kind}: the row and the glass are drawn (${shares[kind]})`)
    assert.equal(shares[`${kind} joined`], shares[kind], `${kind}: joined, the same image`)
  }
})
