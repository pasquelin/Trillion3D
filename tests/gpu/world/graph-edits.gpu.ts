// A material whose graph is given new shapes in turn — edited node by node — leaves its device
// holding no more pipelines after the tenth edit than after the first (`graphEditsPage.ts`): the
// pipelines of a module that held a former shape's program go with that module
// (`../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts`), where each edit kept a set more for
// the device's life; those no module holds are kept a while, so the shape before the last, given
// back, compiles nothing.
//
//   node bench/dawn/proofs.ts tests/gpu/world/graph-edits.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

type Edits = { kept: { kept: number; held: number }[]; back: number }

test('a material edited in turn holds no more pipelines on its device than its first edit did', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'graphEditsPage.ts'),
    'graphEdits',
    'runEdits',
  )) as PageProofResult & Edits
  assertSoundProof(result)
  const { kept, back } = result
  console.log(JSON.stringify({ kept, back }))
  const held = kept.map((read) => read.held)
  assert.ok(held.at(-1)! <= held[0], `held after each edit: ${held.join(', ')}`)
  assert.equal(back, 0, 'the shape before the last, given back, compiles nothing')
})
