// The oracle walks the rows waiting on their hand-over as the camera's kernel does
// (`../shader/askingWgsl.ts`): from the root their entry names, their leaves asking their pages,
// none drawn nor a candidate; the mock device reads them from the list the host wrote in `work`
// (`../asking.ts`), as the kernel's `openAsked` reads it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { dagFixture, wideCamera } from '../../selection/dag.fixture.ts'
import { kernelUniforms, packed } from '../selection/selectionHelpers.fixture.ts'
import { dagWorkLayout } from '../shader/floorWgsl.ts'
import { viewWord } from '../viewLayout.ts'
import { askedRows, evaluateDagSelectionKernel } from './oracle.fixture.ts'

test('a parked row waiting on its hand-over asks the pages it asks shown, and draws none', () => {
  const fixture = dagFixture()
  const { dag, roots } = packed(fixture)
  const uniforms = kernelUniforms(dag, roots, wideCamera(), 0)
  const shown = evaluateDagSelectionKernel(dag, uniforms, [])
  assert.ok(shown.requests.pages.length > 0 && (shown.drawablePageIds ?? []).length > 0)
  const parked = { ...dag, rootNodes: dag.rootNodes.map(() => NO_INDEX) }
  const hidden = evaluateDagSelectionKernel(parked, uniforms, [])
  assert.deepEqual([hidden.requests.pages, hidden.drawablePageIds], [[], []], 'parked: nothing')
  const asking = evaluateDagSelectionKernel(
    parked,
    uniforms,
    Array.from(dag.rootNodes).flatMap((root, w) => [w, root]),
  )
  assert.deepEqual(asking.requests, shown.requests, 'the requests of the rows shown')
  assert.deepEqual([asking.drawablePageIds, asking.work.candidates], [[], 0], 'none drawn')
  fixture.geometry.dispose()
})

test('the mock reads the rows asking from the host’s list: the count its view block holds, the pairs behind the frame counters of the pages it counts', () => {
  const cutView = new Uint32Array(128)
  cutView[viewWord('clusterCount')] = 1000
  cutView[viewWord('askCount')] = 2
  const at = dagWorkLayout(Math.ceil(1000 / WORKGROUP_THREADS)).asking
  const work = new Uint32Array(at + 8)
  work.set([3, 30, 5, 50, 7, 70], at)
  assert.deepEqual(askedRows(work, cutView), [3, 30, 5, 50])
})
