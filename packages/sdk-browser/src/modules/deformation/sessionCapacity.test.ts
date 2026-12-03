import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, seatSourceColumn } from '../../placement/rows/rows.ts'
import { createSessionDeformation } from './session.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

test('a static batch reads its source capacities once and does not rescan them at draw', () => {
  const rows = createPlacementRows(128)
  let reads = 0
  const owners = Array.from({ length: rows.capacity }, () => {
    const mesh = new Mesh()
    Object.defineProperty(mesh, 'waves', {
      get() {
        reads++
        return null
      },
    })
    return mesh
  })
  seatSourceColumn(rows, owners)
  rows.sourceModels = new Set(owners)
  const roots = owners.map((mesh, index) => ({
    pages: [{ drawSource: { node: mesh } }],
    world: mesh.matrixWorld,
    placement: { rows, index },
  })) as unknown as ClusterRoot<PageRec>[]
  const session = createSessionDeformation(roots)
  assert.equal(reads, owners.length, 'one source read per owner, independent of row count')
  session.frame.bases.some = () => {
    throw new Error('draw rescanned static placement records')
  }
  for (let i = 0; i < owners.length; i++) assert.equal(session.any, false)
})

/** A root on rows of its own, which its source alone stands on, morphed by one target. */
function rootOnRowsOfItsOwn() {
  const rows = createPlacementRows(1)
  const mesh = new Mesh()
  ;(mesh as unknown as { morphTargetInfluences: number[] }).morphTargetInfluences = [0.5]
  seatSourceColumn(rows, [mesh])
  rows.sourceModels = new Set([mesh])
  return {
    pages: [{ drawSource: { node: mesh } }],
    world: mesh.matrixWorld,
    placement: { rows, index: 0 },
    deformation: { joints: [], targets: [2] },
  } as unknown as ClusterRoot<PageRec>
}

// A page that adds and removes meshes moved by sources of their own — a game's shots, an editor's
// adds and deletes —: the capacity measured for each one's rows (`placementDeformation`) goes with
// the rows once no root of the session stands on them, where each stayed for the session's life,
// the rows' matrices, flags and sources with it.
test('the rows of roots joined and let go by a compaction are reached by nothing the session holds', async () => {
  const roots = [rootOnRowsOfItsOwn()]
  const session = createSessionDeformation(roots)
  const gone: WeakRef<object>[] = []
  // Each joined in a call of its own: once it returns, the test names its root in `roots` alone.
  const join = () => {
    const root = rootOnRowsOfItsOwn()
    gone.push(new WeakRef(root.placement!.rows))
    session.append([root])
    roots.push(root)
  }
  for (let k = 0; k < 8; k++) join()
  assert.equal(session.recordRanks.length, 9, 'each with a record of its own')
  // The compaction that packs the ranks without them, the root the session opened with staying.
  session.renumber(
    roots,
    renumberingOf(roots.length, (rank) => rank === 0),
  )
  roots.length = 1
  assert.equal(session.ranks, 1)
  assert.deepEqual(session.recordRanks, [0])
  const collected = await collectUntil(() => gone.every((ref) => ref.deref() === undefined))
  assert.ok(collected, 'nothing reaches their rows')
})
