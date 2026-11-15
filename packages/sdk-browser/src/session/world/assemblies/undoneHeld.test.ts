// A merged cell undone while a session reads its resource (`assemblyState.ts`, `undo`): the
// resource is the world's table's to let go (`../cuts.ts`, `release`) — at the session's last hold,
// or with the world — and, let go, nothing keeps it: no later undo of a cell, nor the world's end,
// is waited for. Where the assemblies kept each such resource in a set of their own, pruned only at
// the next undo, a quiet world kept every old merged cut, its tables and its roots' triangles.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { RuntimePrimitive } from '../../../geometry/runtime/runtimePrimitive.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createWorldCuts, newResource } from '../cuts.ts'
import { changed, newAssemblyState, type Parts } from './assemblyState.ts'
import type { Cell } from './cells.ts'
import { fakeRoots } from './assemblies.fixture.ts'

/** A world's table and the resource of a merged cell the session joined, its cell undone as a
 *  placement of it moved, the session reading the resource still. */
function undoneWhileRead(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const cuts = createWorldCuts()
  const parts = { batches: { unseat: () => {} }, hold: cuts.hold, release: cuts.release }
  const state = newAssemblyState(parts as unknown as Parts)
  const runtime = { urls: [] } as unknown as RuntimePrimitive
  const cut = newResource({ key: 'assembly:1', drawn: fakeRoots().drawn }, runtime)
  cuts.hold(cut, true)
  const cell: Cell = { key: '0,0,0', members: new Set(), changed: 0, version: 1 }
  const merged = { owner: {} as Mesh, cut, order: [], parents: new Float64Array(0) }
  cell.merged = { ...merged, live: false, waited: 0, holds: new Set() }
  changed(state, cell)
  assert.equal(cut.released, undefined, 'read by the session: kept')
  return { cuts, cut }
}

test('a merged cell undone while a session reads it is let go at the last hold, kept by nothing', async (t) => {
  const gone = new WeakRef(
    (() => {
      const { cuts, cut } = undoneWhileRead(t)
      // The session lets its batch go (`../contents.ts`, `letGoEmptied`); the world stays quiet.
      cuts.hold(cut, false)
      assert.equal(cut.released, true, 'let go at its last hold')
      return cut
    })(),
  )
  assert.ok(await collectUntil(() => !gone.deref()), 'nothing keeps the resource let go')
})

test('a merged cell undone while a session reads it is let go with the world', (t) => {
  const { cuts, cut } = undoneWhileRead(t)
  cuts.dispose()
  assert.equal(cut.released, true, 'let go with the table')
})
