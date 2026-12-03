// A transmissive surface whose geometry has no texture coordinates is drawn, opened with the world
// or joining it, and the image keeps what lies behind it. A pictured glass joining a session that
// wore no picture turned the texture feedback on while the water pass was granted: the pass kept
// the pipelines of the variant without it, the device was lost and the whole image went
// (`followFeedback`, `../../../packages/sdk-browser/src/blend/growth.ts`).
//
// Its worlds have the bounced light and the reflections' front layer off: the proof's subject is the
// glass, and the settled image of either accumulation follows the join and the world's clock, which
// their own proofs bound. So the joined image
// equals the fresh open's pixel for pixel, and the line it prints gives, for each glass, the
// shares and the reading of the joined pair (`Readings`, `glassNoUvPage.ts`).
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
    const { pixels, bySteps, onGlass, at } = result.readings![kind].joined
    const where = JSON.stringify({ pixels, bySteps, onGlass, at })
    assert.equal(pixels, 0, `${kind}: joined, the same image pixel for pixel (${where})`)
    assert.equal(shares[`${kind} joined`], shares[kind], `${kind}: joined, the same coverage`)
  }
})
