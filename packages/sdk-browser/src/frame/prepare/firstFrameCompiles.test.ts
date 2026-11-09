// Prepare waits for the compiles its first frame binds, never for a candidate only started
// (`started`): the stages the texture eviction sorts with, compiled ahead of the pass that will
// bind them, are kept compiling, and prepare ends and the first frame draws the scene meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  assertBothQuadPagesDrawn,
  disposeQuadRun,
  flushedImage,
  quadBackend,
} from '../backend/testScenes.fixture.ts'
import { pipelineLabel } from '../../lighting/deferred/compileLedger.ts'

const COMPILES = ['createRenderPipelineAsync', 'createComputePipelineAsync'] as const
/** The candidates kept compiling: the eviction queue's sort stages (`startedComputeStages`). */
const CANDIDATE = /texture eviction queue/

/** A device whose candidates compile until the test lets them land (`land`); every other compile
 *  lands at once. */
function slowCandidates() {
  const { device } = fakeDevice({ ...BACKEND, asyncPipelines: true })
  const waiting: (() => void)[] = []
  for (const name of COMPILES) {
    const compile = device[name] as (descriptor: GPUComputePipelineDescriptor) => Promise<never>
    device[name] = ((descriptor: GPUComputePipelineDescriptor) =>
      CANDIDATE.test(pipelineLabel(descriptor))
        ? new Promise((resolve, reject) =>
            waiting.push(() => compile.call(device, descriptor).then(resolve, reject)),
          )
        : compile.call(device, descriptor)) as never
  }
  return { device, waiting, land: () => waiting.splice(0).forEach((landed) => landed()) }
}

const turn = () => new Promise((resolve) => setImmediate(resolve))

test('prepare ends, and the first frame draws, while candidates still compile', async () => {
  const { device, waiting, land } = slowCandidates()
  const { fixture, backend } = quadBackend(device)
  let prepared = false
  const preparing = backend.prepare().then(() => void (prepared = true))
  try {
    for (let round = 0; !prepared && round < 2_000; round++) await turn()
    assert.ok(prepared, 'prepare ended with candidates in flight')
    assert.ok(waiting.length > 0, 'the candidates still compile')
    await flushedImage(backend)
    assertBothQuadPagesDrawn(backend)
    assert.ok(waiting.length > 0, 'the first frame waited for none of them')
  } finally {
    land()
    await preparing
    disposeQuadRun(backend, fixture)
  }
})
