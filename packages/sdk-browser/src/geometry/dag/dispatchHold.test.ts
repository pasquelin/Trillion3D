// What a main dispatch claims, given back when its image is dropped (`holdDispatch`, `./dispatch.ts`), with no GPU: the owner's serial
// and the view's cut, the readback's stamps, the post pass left open — and the list of visible clusters the cut is said to have
// written, so that a cut that never ran is never said to stand on a list it did not write (`./cutStands.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdDispatch, type MainCut } from './dispatch.ts'
import { createCutOwner } from './owner/cutOwner.ts'

// Mutant: `visible` not put back by the returned function, red.
test('a dropped image puts back the list of visible clusters its cut was said to write', () => {
  const before = {} as GPUBuffer,
    written = {} as GPUBuffer
  const cut = {
    resources: { owner: createCutOwner() },
    state: { readback: undefined, owed: -1 },
    visible: before,
  } as unknown as MainCut
  const undo = holdDispatch(cut)
  cut.visible = written
  undo()
  assert.equal(cut.visible, before)
})
