// The cut rule's readiness over a packing counts its host tables, which the CPU total holds beside
// the decoded pages (`../../session/memory/memoryBudget.ts`): they follow the resident pages, never the
// catalogue nor the placements — one state a share (a page array on a node array), however many
// placements read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ruleDag } from '../cut/cutRule.fixture.ts'
import { stripUniforms } from '../cut/cutRuleBackends.fixture.ts'
import { createDagReadiness } from './readiness.ts'
import { packDagSelection } from './pack/pack.ts'
import { appendDagRoots } from './pack/packAppend.ts'
import { scene } from './pack/packAppend.fixture.ts'
import { pageResidency } from './readiness.fixture.ts'
import { infoOfPacked } from '../selection/placements.ts'
import type { PackedDag } from './types.ts'

test('the readiness holds nothing until a page is resident, and nothing once all have left', () => {
  const dag = ruleDag(64)
  const { packed } = stripUniforms(dag, 0.1)
  const readiness = createDagReadiness(packed)
  const none = new Uint8Array(packed.pageCount)
  readiness.apply(pageResidency(none))
  assert.equal(readiness.hostBytes, 0)
  readiness.apply(pageResidency(new Uint8Array(packed.pageCount).fill(1)))
  assert.ok(readiness.hostBytes > 0)
  readiness.apply(pageResidency(none))
  assert.equal(readiness.hostBytes, 0)
})

/** The readiness of `packed`, and the cluster record each packed page reads. */
function readinessOf(packed: PackedDag) {
  const readiness = createDagReadiness(packed)
  const recordOf = (page: number) => infoOfPacked(packed.pageIndex, packed.infoShift, page)
  return { readiness, recordOf }
}

/** `ruleDag(64)` as a root. */
function ruleRoot() {
  const dag = ruleDag(64)
  const { world, pages, culling, structure } = dag
  return { dag, root: { world, pages, culling, structure } }
}

test('the placements of one page array read one state, held while one of its pages is resident', () => {
  const { dag, root } = ruleRoot()
  const count = dag.pages.length
  const pairs = ({ readiness, recordOf }: ReturnType<typeof readinessOf>, base: number) =>
    Array.from({ length: count }, (_, p) => {
      const n = recordOf(base + p)
      return [readiness.isReady(n), readiness.isChildReady(n)]
    })
  const single = (resident: number) => {
    const alone = readinessOf(stripUniforms(dag, 0.1).packed)
    alone.readiness.apply(pageResidency(new Uint8Array(count).fill(resident)))
    return { pairs: pairs(alone, 0), bytes: alone.readiness.hostBytes }
  }
  const all = single(1),
    none = single(0)
  const placed = readinessOf(packDagSelection([root, root, root])),
    { readiness } = placed
  readiness.apply(pageResidency(new Uint8Array(count * 3)))
  assert.equal(readiness.heldShares, 0)
  readiness.apply(pageResidency(new Uint8Array(count * 3).fill(1)))
  assert.equal(readiness.heldShares, 1, 'one state for the three placements')
  for (const w of [0, 1, 2]) assert.deepEqual(pairs(placed, count * w), all.pairs)
  assert.equal(readiness.hostBytes, all.bytes, 'three placements hold what one does')
  // Its pages gone, the share reads the shared state again and holds nothing.
  readiness.apply(pageResidency(new Uint8Array(count * 3)))
  assert.equal(readiness.heldShares, 0)
  assert.equal(readiness.hostBytes, 0)
  for (const w of [0, 1, 2]) assert.deepEqual(pairs(placed, count * w), none.pairs)
})

// The goal of the shares: the editor's foliage places one compiled model a million times, and the
// residency the cut rule reads is the model's — 100 000 placements held 423 MB of states, one each.
test('a thousand placements of one compiled model hold one readiness state, the bytes of one', () => {
  const { dag, root } = ruleRoot()
  const count = dag.pages.length
  const held = (placements: number) => {
    const roots = Array.from({ length: placements }, () => root)
    const readiness = createDagReadiness(packDagSelection(roots))
    readiness.apply(pageResidency(new Uint8Array(count * placements).fill(1)))
    return { states: readiness.heldShares, bytes: readiness.hostBytes }
  }
  const one = held(1)
  assert.ok(one.bytes > 0, 'a resident model holds a state')
  assert.deepEqual(held(1000), one)
})

test('two page arrays on one primitive hold a state each', () => {
  const { dag, root } = ruleRoot()
  const count = dag.pages.length
  const { readiness, recordOf } = readinessOf(
    packDagSelection([root, { ...root, pages: [...dag.pages] }]),
  )
  assert.equal(readiness.shareCount, 2)
  readiness.apply(pageResidency(new Uint8Array(count * 2).fill(1, count)))
  assert.equal(readiness.heldShares, 1)
  const ready = (base: number) =>
    Array.from({ length: count }, (_, p) => readiness.isReady(recordOf(base + p)))
  assert.notDeepEqual(ready(0), ready(count), 'the second resident, the first not')
})

test('a page array without a cluster structure reads its own state with nothing resident', () => {
  const dag = ruleDag(16)
  const root = { world: dag.world, pages: dag.pages, culling: dag.culling }
  const { readiness, recordOf } = readinessOf(
    packDagSelection([root, { ...root, pages: [...dag.pages] }]),
  )
  readiness.apply(pageResidency(new Uint8Array(dag.pages.length * 2).fill(1, 0, 1)))
  assert.equal(readiness.heldShares, 1)
  assert.equal(readiness.isReady(recordOf(0)), true)
  assert.equal(readiness.isReady(recordOf(dag.pages.length)), false)
})

test('placements a growth appends to a share it holds bring no state: they read its records', () => {
  const { roots, capacity } = scene()
  const packed = packDagSelection(roots.slice(0, 2), capacity)
  const { readiness, recordOf } = readinessOf(packed)
  assert.ok(appendDagRoots(packed, roots.slice(2)), 'the room holds them')
  assert.equal(readiness.append(), 1, 'the shares appended start past the one held')
  assert.deepEqual([packed.shares.length, readiness.shareCount], [1, 1])
  const pages = packed.live!.pages,
    per = pages / roots.length
  readiness.apply(pageResidency(new Uint8Array(pages).fill(1)))
  assert.equal(readiness.heldShares, 1)
  // The last placement's pages are the first one's records, ready alike.
  for (let p = 0; p < per; p++) assert.equal(recordOf(4 * per + p), recordOf(p))
})
