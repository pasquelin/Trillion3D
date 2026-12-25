// The clusters' edges measured (`GpuSelection.measured`, `./runtime/runtimeFace.ts`) undo the cut that stood (`./cutStands.ts`): the
// cluster cull sends a cluster to a raster by them, and a cut made on the ones before is not the cut made now — also where the image
// that cut again after the measure was dropped, and the cut before it given back (`holdDispatch`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectionCut } from './runtime/runtimeFace.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import { createCutOwner, MAIN_VIEW, noteCut } from './owner/cutOwner.ts'
import { cutStands } from './cutStands.ts'
import { holdDispatch, type MainCut } from './dispatch.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { copySelectionUniforms } from '../../gpu/core/selectionCopy.ts'

/** A main cut that stood under `uniforms`, and the face that is told the edges were measured. */
function standing() {
  const uniforms = createSelectionUniforms()
  const owner = createCutOwner(),
    state = createDagRuntimeState()
  const stamp = {
    uniforms: copySelectionUniforms(uniforms),
    residency: state.residencyRevision,
    world: state.worldRevision,
  }
  noteCut(owner, MAIN_VIEW, stamp)
  state.readback = { ...stamp }
  const visible = {} as GPUBuffer
  const resources = { owner, visible, asking: { count: 0 }, repeat: null }
  const cut = { resources, state, visible } as unknown as MainCut
  const run = { resources, state, uploadResidency: {} }
  const face = selectionCut(
    run as never,
    () => true,
    () => {},
  )
  return { cut, face, uniforms, owner, state, stamp }
}

// Mutant: `measured` leaving the main cut as it stood, red on both.
test('a measure of the edges undoes the cut that stood, also after an image dropped', () => {
  const s = standing()
  assert.equal(cutStands(s.cut, s.uniforms), true, 'it stands')
  s.face.measured!()
  assert.equal(cutStands(s.cut, s.uniforms), false, 'measured since: cut again')
  // An image that cut again, then was dropped: the cut before it given back, still undone.
  const t = standing()
  t.face.measured!()
  const undo = holdDispatch(t.cut)
  noteCut(t.owner, MAIN_VIEW, { ...t.stamp, uniforms: copySelectionUniforms(t.uniforms) })
  undo()
  assert.equal(cutStands(t.cut, t.uniforms), false, 'dropped: the cut given back stays undone')
})
