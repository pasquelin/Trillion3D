// A growth of the cut's tables put in place (`commitGrownTables`, `./queueGrowth.ts`) undoes the cut that stood (`./cutStands.ts`):
// the lists it laid out anew hold none of the last cut's, and the next image cuts again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from './placement/placementTree.fixture.ts'
import { packDagSelection } from './pack/pack.ts'
import { createDagResources } from './resources.ts'
import { commitGrownTables, holdListCaps, tablesHeld } from './queueGrowth.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { copySelectionUniforms } from '../../gpu/core/selectionCopy.ts'
import { MAIN_VIEW, noteCut } from './owner/cutOwner.ts'
import { cutStands } from './cutStands.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

// Mutant: the growth's settle cutting no view again (`recutMain` and `recutView` out of it), red.
test('the lists laid out anew by a growth undo the cut that stood', async () => {
  installGpuGlobals()
  const packed = packDagSelection(placementField(8, 6)),
    gpu = fakeDevice({ ...BACKEND, packed })
  const resources = (await createDagResources(gpu.device, packed))!
  const state = createDagRuntimeState()
  const uniforms = createSelectionUniforms()
  const stamp = {
    uniforms: copySelectionUniforms(uniforms),
    residency: state.residencyRevision,
    world: state.worldRevision,
  }
  noteCut(resources.owner, MAIN_VIEW, stamp)
  state.readback = { ...stamp }
  const cut = { resources, state, visible: resources.visible }
  assert.equal(cutStands(cut, uniforms), true, 'the cut stands before the growth')
  // Caps below the field's nodes and pages: the flags and the lists take another shape.
  holdListCaps(resources, state, { nodes: 2, candidates: 4, visible: 1000 })
  tablesHeld(resources, state)
  await state.growing
  assert.ok(commitGrownTables(state), 'put in place at a frame’s entry')
  assert.equal(cutStands(cut, uniforms), false, 'the lists laid out anew hold no cut')
})
