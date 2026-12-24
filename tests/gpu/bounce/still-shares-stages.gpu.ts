// Where the probes' shares part from the light of a still view (#1663): the mean light after the trace, the composite, the filter, the
// pixels' integration and the history (`stillSharesStagesPage.ts`), beside two references with no most a ray adds and sixty-four directions
// a texel. It prints; it judges that every run was drawn alone.
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares-stages.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { Stages } from './stillSharesStagesPage.ts'

test('the light of a still view, stage by stage, under each share of the probes', async () => {
  const { runs } = (await soundPageProof(
    resolve(import.meta.dirname, 'stillSharesStagesPage.ts'),
    'stillSharesStages',
  )) as PageProofResult & Stages
  for (const [name, read] of Object.entries(runs))
    console.log(JSON.stringify({ name, ...read, byProbe: undefined }))
  for (const [name, { frames }] of Object.entries(runs)) assert.equal(frames, 80, name)
})
