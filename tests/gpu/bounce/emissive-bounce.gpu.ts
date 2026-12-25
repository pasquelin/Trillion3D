// A world lit by its emissive surfaces alone bounces their light: the probes are rigged by an emissive surface as by a lamp or a sky
// light (`bounceHasLight`), and the floor before an emissive panel is lit, where the same floor before a dark panel is black; the
// panel switched off or on once the world held, the floor follows (`emissiveBouncePage.ts`). At the level of each gather: the view
// probes' and the diffuse grid's.
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/emissive-bounce.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { Floor } from './emissiveBouncePage.ts'

test('a world lit by an emissive panel alone lights its floor by the bounce, and follows the panel, at the level of each gather', async () => {
  const result = (await soundPageProof(
    resolve(import.meta.dirname, 'emissiveBouncePage.ts'),
    'emissiveBounce',
    'run',
  )) as PageProofResult & {
    floors: Record<
      'max' | 'balanced',
      Record<'lit' | 'dark' | 'dimmed' | 'brightened' | 'low' | 'lowered', Floor>
    >
  }
  console.log(JSON.stringify(result.floors))
  for (const [level, floors] of Object.entries(result.floors)) {
    const { lit, dark, dimmed, brightened, low, lowered } = floors
    for (const [name, floor] of Object.entries(floors))
      assert.ok(floor.held, `${level}: ${name} holds`)
    assert.ok(dark.mean < 1, `${level}: the floor before a dark panel is black: ${dark.mean}`)
    assert.ok(
      lit.mean > 8,
      `${level}: the floor before an emissive panel is lit by the bounce: ${lit.mean}`,
    )
    assert.ok(
      dimmed.mean < 1,
      `${level}: the panel switched off, the floor is black again: ${dimmed.mean}`,
    )
    assert.ok(
      Math.abs(brightened.mean - lit.mean) < lit.mean / 10,
      `${level}: the panel switched on, the floor is lit as the world opened so: ${brightened.mean} against ${lit.mean}`,
    )
    assert.ok(
      Math.abs(lowered.mean - low.mean) < low.mean / 10,
      `${level}: the panel lowered, the floor is as dim as the world opened so: ${lowered.mean} against ${low.mean}`,
    )
  }
})
