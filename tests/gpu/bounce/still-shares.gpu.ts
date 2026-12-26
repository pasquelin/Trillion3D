// The view probes traced a share an image (`viewProbeAmortizedTracing`) keep a still view's bounced light: on a world lit by one small lamp, the
// far wall's mean light and its grain beside those with every probe traced (`stillSharesPage.ts`). A probe between its turns gives back the
// light the plain probes gathered, no more, no less: whatever the most a ray adds takes from it (some 13 % here, beside the exact mode's light,
// printed at each run) is the plain probes' own, and a share that gave another light than theirs would be wrong. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { run } from './stillSharesPage.ts'

/** The bounds, set before the first run: the mean light within 8 % of that it is judged beside, the grain at most twice that with every probe traced, and
 *  the light of the last frames within 3 % of the first ones': a light that feeds on itself goes on rising. */
const LIGHT = 0.08
const GRAIN = 2
const DRIFT = 0.03

// Every period that leaves its bounds beside the run with every probe traced (`off`) is named, with its numbers. The light beside the exact
// mode's (`reference`, `light`) is printed with every run.
test('a still view keeps its bounced light and its grain, the probes traced a share an image', async () => {
  const { runs } = (await soundPageProof(
    resolve(import.meta.dirname, 'stillSharesPage.ts'),
    'stillShares',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  const { reference, off, ...shares } = runs
  const ratio = (light: number, of: number) => Number((light / of - 1).toFixed(4))
  const left: string[] = []
  for (const [name, { held, frames, light, grain, halves }] of Object.entries(runs)) {
    assert.ok(held, name)
    assert.equal(frames, off!.frames, name)
    const read = {
      light: ratio(light, reference!.light),
      besideOff: ratio(light, off!.light),
      grain: grain / off!.grain,
      drift: ratio(halves[1]!, halves[0]!),
    }
    console.log(name, JSON.stringify({ measured: light, ...read }))
    if (!(name in shares)) continue
    if (Math.abs(read.besideOff) >= LIGHT) left.push(`${name}: light ${read.besideOff}`)
    if (read.grain >= GRAIN) left.push(`${name}: grain ${read.grain}`)
    if (Math.abs(read.drift) >= DRIFT) left.push(`${name}: drift ${read.drift}`)
  }
  assert.ok(off!.light > 0 && off!.grain > 0, 'a wall lit by the bounce, with a grain')
  assert.deepEqual(left, [], 'every share within its bounds')
})
