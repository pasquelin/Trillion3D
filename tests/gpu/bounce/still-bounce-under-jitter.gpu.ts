// A still view's bounce keeps its grain under a sub-pixel jitter (#1581): on the reference proof's emitter world, the screen probes'
// output over frames drawn with the temporal antialiasing's own jitter has the grain of frames drawn steady — its mean over every batch
// lies between the least and the greatest of the steady batches' (`stillBounceUnderJitterPage.ts`). The probes read each history, the
// pixels' and the probes', where the camera alone carries a still point, the change of jitter between the two images taken out
// (`stillPast`): a history read where the last image's jitter put the point is resampled each image, its grain smoothed and moved.
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-bounce-under-jitter.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import type { run } from './stillBounceUnderJitterPage.ts'

test('a still view’s bounce keeps under the antialiasing’s jitter the grain it has in steady frames', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'stillBounceUnderJitterPage.ts'),
    'stillBounceUnderJitter',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { held, frames, steady, jittered } = result
  console.log(JSON.stringify({ steady, jittered }))
  assert.equal(held, true)
  assert.deepEqual([steady.frames, jittered.frames], [frames, frames])
  assert.equal(steady.jitters, 0, 'the steady frames are drawn without a jitter')
  assert.ok(jittered.jitters >= 8, `the antialiasing's own jitter: ${jittered.jitters} offsets`)
  assert.ok(steady.grain > 0, 'the bounce has a grain')
  const [least, greatest] = [minOf(steady.batches), maxOf(steady.batches)]
  assert.ok(
    jittered.grain >= least && jittered.grain <= greatest,
    `jittered ${jittered.grain}, steady batches from ${least} to ${greatest}`,
  )
})
