// A refusal of the trace's kernels asked before the traced reflections module's stop lands stale
// (`kernelsRefusal`): the stop forgot the refusals (`forgetRefusedKernels`), so the next start asks
// them again and tells its own refusal, never kept from the run before nor told for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { forgetRefusedKernels, kernelsRefusal, kernelsRefusedFor } from './reflectionStages.ts'

/** A session whose refusals told are counted. */
function session() {
  const told: unknown[] = []
  const rt = {
    vis: {},
    diag: { diagnosticFailure: (_name: string, error: unknown) => void told.push(error) },
  } as unknown as Pick<WebgpuPagesRuntime, 'vis' | 'diag'>
  return { rt, told }
}

test('a refusal landing after the stop is stale: not kept, not told; the next start asks again', () => {
  const { rt, told } = session()
  const refused = kernelsRefusal(rt, WORD_LIGHT_FORMAT)
  forgetRefusedKernels(rt.vis)
  refused(new Error('refused before the stop'))
  assert.equal(kernelsRefusedFor(rt.vis, WORD_LIGHT_FORMAT), false, 'the start asks again')
  assert.deepEqual(told, [], 'not told for the run before')
})

test("a refusal of the run's own ask is kept and told once", () => {
  const { rt, told } = session()
  forgetRefusedKernels(rt.vis)
  const error = new Error('refused')
  kernelsRefusal(rt, WORD_LIGHT_FORMAT)(error)
  assert.equal(kernelsRefusedFor(rt.vis, WORD_LIGHT_FORMAT), true, 'not asked again')
  assert.deepEqual(told, [error])
  forgetRefusedKernels(rt.vis)
  assert.equal(kernelsRefusedFor(rt.vis, WORD_LIGHT_FORMAT), false, 'forgotten by the stop')
})
