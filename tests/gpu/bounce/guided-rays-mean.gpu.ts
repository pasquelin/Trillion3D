// The guided rays (`viewProbeGuidedRays`) and one ray a texel are two estimates of one light: held by no most a ray adds, their means agree,
// with the filter between probes and without. On the still view of a small lamp before a wall, a probe every eight pixels and sixty-four
// directions a texel (`stillSharesStagesPage.ts`). A ray drawn at an endless weight, one in some thousands, moved them apart by a fifth. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/guided-rays-mean.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import type { Stages } from './stillSharesStagesPage.ts'

/** The most the two means part by. */
const MEAN = 0.03

test('guided rays read the light one ray a texel reads, no ray held, with the filter between probes and without', async () => {
  const { runs } = (await soundPageProof(
    resolve(import.meta.dirname, 'stillSharesStagesPage.ts'),
    'stillSharesStages',
    'unheld',
  )) as PageProofResult & Stages
  const left: string[] = []
  for (const [name, { byProbe, places: _, ...read }] of Object.entries(runs)) {
    const plain = runs[name.replace(/^guided( every ray)?/, 'off')]
    // The error of the difference of the means, probe by probe.
    const apart = plain?.byProbe.map((light, p) => (byProbe[p] ?? NaN) - light) ?? [0]
    const spread = Math.sqrt(mean(apart.map((d) => (d - mean(apart)) ** 2)) / apart.length)
    const besideOff = plain && read.kept / plain.kept - 1
    const besideOffProbes = plain && read.filtered / plain.filtered - 1
    const error = plain && spread / plain.filtered
    console.log(JSON.stringify({ name, besideOff, besideOffProbes, error, ...read }))
    if (name.startsWith('guided') && !(Math.abs(besideOff!) < MEAN))
      left.push(`${name}: ${besideOff}`)
  }
  assert.deepEqual(left, [], 'every mean within its bound')
})
