// A material whose graph is given new shapes in turn — edited node by node —, transparent, cut and
// moved by its graph under a sun that casts its shadow, a post-process material or a light function,
// leaves its device holding no more pipelines, nor modules of a program, after the tenth edit than
// after the first (`graphEditsPage.ts`): every table that compiles a program lets an edit's go with
// the graph it was compiled of, and the pipelines of a module that held it go with that module
// (`../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts`), where each edit kept a set more
// for the device's life; those no module holds are kept a while, so the shapes before the last,
// given back, compile nothing.
//
//   node bench/dawn/proofs.ts tests/gpu/world/graph-edits.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { LINGER_MS } from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

type Edits = {
  kept: { kept: number; held: number; modules: number }[]
  back: number
  labels: string[]
  sinceLastEdit: number
  /** The edits past which nothing grows (`WARM`). */
  warm: number
}

/** The edits of the page's `method`: past the first edits (`warm`), the device holds no more
 *  pipelines nor modules of a program after the last than it did — some, the first edit compiling
 *  its program —, and the shapes before the last, given back while the device keeps them
 *  (`LINGER_MS`), compile nothing. */
async function assertEdits(method: string) {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'graphEditsPage.ts'),
    'graphEdits',
    method,
  )) as PageProofResult & Edits
  assertSoundProof(result)
  const { kept, back, labels, sinceLastEdit, warm } = result
  console.log(JSON.stringify({ method, kept, back, labels, sinceLastEdit }))
  const held = kept.map((read) => read.held),
    modules = kept.map((read) => read.modules)
  assert.ok(held.at(-1)! <= held[warm - 1], `held after each edit: ${held.join(', ')}`)
  assert.ok(modules[0] > 0, 'the first edit compiled its program')
  assert.ok(
    modules.at(-1)! <= modules[warm - 1],
    `modules of a program after each edit: ${modules.join(', ')}`,
  )
  if (sinceLastEdit < LINGER_MS)
    assert.equal(back, 0, `the shapes before the last, given back, compile nothing: ${labels}`)
}

test('a transparent material edited in turn holds no more pipelines than its first edit did', () =>
  assertEdits('runEdits'))

test('a material cut and moved by its graph, casting its shadow, edited in turn holds no more pipelines than its first edit did', () =>
  assertEdits('runCutEdits'))

test('a post-process material edited in turn holds no more pipelines than its first edit did', () =>
  assertEdits('runPostEdits'))

test('a light function edited in turn, in the atlas and in the surface cache, holds no more pipelines than its first edit did', () =>
  assertEdits('runLightFunctionEdits'))
