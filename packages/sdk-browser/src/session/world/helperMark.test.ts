import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { heldHelpers, helperRoots, markHelper } from './helperMark.ts'

test('the helpers the page dropped leave the list with them, no pick reading it: worlds opened one after another never grow it', async () => {
  const before = heldHelpers()
  const kept = markHelper(new Group())
  ;(() => {
    for (let k = 0; k < 64; k++) markHelper(new Group())
  })()
  assert.equal(heldHelpers(), before + 65)
  assert.ok(
    await collectUntil(() => heldHelpers() === before + 1, 20, 10),
    'the helpers dropped are taken out of the list',
  )
  assert.ok(helperRoots().includes(kept), 'a helper alive stays in it')
})
