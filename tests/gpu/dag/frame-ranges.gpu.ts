// A camera cut on a small binding cuts on the GPU as the whole cut does: the shipped kernels and
// resources, the device the engine opens, and that same device reporting a binding that holds the
// largest buffer the cut binds and the decoded records of its visible list, and no more
// (`frameRangesPage.ts`). Once refused — its tables in parts, 12 storage bindings past a stage's
// 10 —, the device is accepted now: every table is a record table, those past the binding bound
// whole, the stage binds the readout, `work`, the visible clusters and their records and edges.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

test('a cut past one binding cuts as the whole cut, on the GPU', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'frameRangesPage.ts'),
    'frameRanges',
  )) as typeof import('./frameRangesPage.ts')
  const pageErrors: string[] = []
  const { adapter, storage, storageBindings, refusal, errors, whole, split, past } =
    await runOnDawn(page.cutWholeAndSplit, [0.25, 0.5, 2], pageErrors)
  console.log(
    JSON.stringify({
      adapter,
      storageBindings,
      storage,
      past,
      drawn: whole?.map(({ pageIds }) => pageIds.length),
    }),
  )
  assert.deepEqual([...errors, ...pageErrors], [])
  assert.equal(refusal, undefined, 'the engine accepts the narrow device')
  assert.ok(whole && split, 'the cut does not mount')
  assert.ok(past > 0, 'a record table lies past the binding')
  assert.equal(
    storage,
    5,
    'the stage declares the readout, `work`, the visible clusters, their records and edges',
  )
  assert.ok(storage <= storageBindings, 'the narrow device binds every storage buffer of the stage')
  for (const [k, cut] of whole.entries()) {
    assert.ok(cut.pageIds.length > 0, `the scene draws at ${cut.pixelError} px`)
    assert.ok(cut.frustumRejected > 0, 'some of it lies outside the view')
    assert.deepEqual(split[k], cut, `the same cut at ${cut.pixelError} px`)
  }
})
