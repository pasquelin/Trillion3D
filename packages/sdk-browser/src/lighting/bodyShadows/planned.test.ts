// The objects that cast a body shadow (`planned.ts`), read of the roots that joined alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { capsuleObjectsOf } from './planned.ts'

test('a root that joins is read alone, and gives another list only where its object casts', () => {
  let reads = 0
  const rootOf = (casts: boolean) => {
    const node = {
      placedSwitches: {
        castCapsuleDirectShadow: false,
        castCapsuleIndirectShadow: casts,
        shadowCapsules: [],
        capsuleIndirectShadowMinVisibility: 0.1,
      },
      matrixWorld: { elements: new Float64Array(16) },
    }
    return {
      node,
      pages: [
        {
          get drawSource() {
            return (reads++, { node })
          },
        },
      ],
    }
  }
  const roots = [rootOf(true), rootOf(false)]
  const layout = { selectionRoots: roots, ranksEpoch: 0, rootsLeft: 0, rootIndex: { revision: 0 } }
  const rt = { layout } as never
  const objects = () => capsuleObjectsOf(rt)
  const first = objects()
  assert.deepEqual(
    first.map(({ node }) => node),
    [roots[0].node],
  )
  reads = 0
  roots.push(rootOf(false))
  assert.equal(objects(), first)
  const alone = reads
  roots.push(rootOf(true))
  assert.deepEqual(
    objects().map(({ node }) => node),
    [roots[0].node, roots[3].node],
  )
  assert.notEqual(objects(), first)
  assert.equal(reads, 2 * alone, 'each joined root alone')
  // One let go for good casts no more, before any compaction, a root joining or not.
  rootWritten(0)
  Object.assign(roots[0], { left: true })
  layout.rootsLeft++
  assert.deepEqual(
    objects().map(({ node }) => node),
    [roots[3].node],
  )
  layout.ranksEpoch++
  roots.length = 1
  assert.equal(objects().length, 0)
})

test('a mesh whose row is parked casts no more, and the one its row is seated on next casts, no root joining', () => {
  const nodeOf = () => ({
    placedSwitches: {
      castCapsuleDirectShadow: false,
      castCapsuleIndirectShadow: true,
      shadowCapsules: [],
      capsuleIndirectShadowMinVisibility: 0.1,
    },
    matrixWorld: { elements: new Float64Array(16) },
  })
  const [first, second, third] = [nodeOf(), nodeOf(), nodeOf()]
  const sources: (object | null)[] = [first, second]
  const rows = { sources }
  const roots = sources.map((_, index) => ({ pages: [{}], placement: { rows, index } }))
  const layout = { selectionRoots: roots, ranksEpoch: 0, rootsLeft: 0, rootIndex: { revision: 0 } }
  const nodes = () => capsuleObjectsOf({ layout } as never).map(({ node }) => node as object)
  assert.deepEqual(nodes(), [first, second])
  for (const [seated, held] of [
    [null, [second]],
    [third, [second, third]],
  ] as const) {
    sources[0] = seated
    layout.rootIndex.revision++
    rootWritten(0)
    assert.deepEqual(nodes(), held)
  }
})
