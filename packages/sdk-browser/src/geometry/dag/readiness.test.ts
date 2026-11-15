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

/** The change list naming the packed pages from `from` up to `to`, as the journal hands it. */
const changesOf = (from: number, to: number) => ({
  pages: Int32Array.from({ length: to - from }, (_, k) => from + k),
  count: to - from,
})

/** The flags of `placements` placements of a page array of `count` pages as the pool gives them:
 *  a page resident or not for every placement alike, by `resident(rank)`. */
const poolFlags = (count: number, placements: number, resident: (rank: number) => boolean) =>
  pageResidency(
    Uint8Array.from({ length: count * placements }, (_, i) => (resident(i % count) ? 1 : 0)),
  )

/** What `readiness` holds: the two readings of each cluster record below `records`, its states
 *  and their bytes. */
const stateOf = (readiness: ReturnType<typeof createDagReadiness>, records: number) => ({
  pairs: Array.from({ length: records }, (_, n) => [
    readiness.isReady(n),
    readiness.isChildReady(n),
  ]),
  states: readiness.heldShares,
  bytes: readiness.hostBytes,
})

/** Two placements of `ruleDag(64)`'s page array, one share, then a copy of the array, a share of
 *  its own whose first placement's packed pages lie past its cluster records. */
function twoShares() {
  const { dag, root } = ruleRoot()
  const roots = [root, root, { ...root, pages: [...dag.pages] }]
  return { count: dag.pages.length, packed: () => packDagSelection(roots) }
}

test('a change list naming only pages of placements past their share’s first moves nothing', () => {
  const { dag, root } = ruleRoot()
  const count = dag.pages.length
  const readiness = createDagReadiness(packDagSelection([root, root, root]))
  readiness.apply(
    poolFlags(count, 3, (rank) => rank % 4 !== 1),
    changesOf(0, count),
  )
  const held = stateOf(readiness, count)
  assert.equal(held.states, 1, 'the first placement’s pages hold the share')
  // Later placements' pages alone — a placement a growth appended to a known share — are read at
  // the share's first placement, whose flags did not move: nothing does.
  const moved = readiness.apply(
    poolFlags(count, 3, () => true),
    changesOf(count, 3 * count),
  )
  assert.deepEqual([...moved.pages], [])
  assert.deepEqual(stateOf(readiness, count), held)
})

test('a change list naming a share’s first placement moves that share alone, at its records', () => {
  const { count, packed } = twoShares()
  const listed = createDagReadiness(packed()),
    whole = createDagReadiness(packed())
  const thirdPlacement = changesOf(2 * count, 3 * count)
  const moved = [
    ...listed.apply(
      poolFlags(count, 3, () => true),
      thirdPlacement,
    ).pages,
  ]
  // As every share read with the third placement's pages alone resident.
  const third = new Uint8Array(3 * count).fill(1, 2 * count)
  assert.ok(moved.length > 0, 'a record moved')
  assert.ok(
    moved.every((n) => n >= count && n < 2 * count),
    'the second share’s records',
  )
  assert.deepEqual(moved, [...whole.apply(pageResidency(third)).pages])
  assert.deepEqual(stateOf(listed, 2 * count), stateOf(whole, 2 * count))
  assert.equal(listed.heldShares, 1)
  // Its pages leaving through the list, nothing is held again.
  listed.apply(
    poolFlags(count, 3, () => false),
    thirdPlacement,
  )
  assert.deepEqual([listed.heldShares, listed.hostBytes], [0, 0])
})

test('a change list naming every page settles as the call without one, step after step', () => {
  const { count, packed } = twoShares()
  const listed = createDagReadiness(packed()),
    whole = createDagReadiness(packed())
  for (const resident of [(rank: number) => rank % 5 !== 2, (rank: number) => rank % 3 === 0]) {
    const flags = poolFlags(count, 3, resident)
    const fromList = [...listed.apply(flags, changesOf(0, 3 * count)).pages],
      fromAll = [...whole.apply(flags).pages]
    assert.ok(fromAll.length > 0, 'a record moved')
    assert.deepEqual(fromList, fromAll)
    assert.deepEqual(stateOf(listed, 2 * count), stateOf(whole, 2 * count))
  }
})

// Load at best: the cut reads a page given up for good beside its residency
// (`PageResidency.refused`), so a root whose bytes never come holds its sibling roots back no longer.
test('a root given up for good, read beside the residency, lets its sibling roots draw; taken back or loaded, it counts again', () => {
  const { dag, root } = ruleRoot()
  const s = dag.structure
  const first = s.roots.find((p) => s.sources[p] >= 0)!
  const [kept, lost] = s.roots.filter((p) => s.sources[p] === s.sources[first])
  assert.ok(lost !== undefined, 'a group of two roots at least')
  const { readiness, recordOf } = readinessOf(packDagSelection([root]))
  const resident = new Uint8Array(dag.pages.length).fill(1)
  resident[lost] = 0
  const refusing = { ...pageResidency(resident), refused: (page: number) => +(page === lost) }
  const named = changesOf(lost, lost + 1)
  readiness.apply(pageResidency(resident))
  assert.equal(readiness.isReady(recordOf(kept)), false, 'its sibling may still come: it waits')
  readiness.apply(refusing, named)
  assert.deepEqual(
    [readiness.isReady(recordOf(kept)), readiness.isReady(recordOf(lost))],
    [true, false],
    'given up: the rest draws, never it',
  )
  readiness.apply(pageResidency(resident), named)
  assert.equal(readiness.isReady(recordOf(kept)), false, 'taken back: waited for again')
  readiness.apply(refusing, named)
  resident[lost] = 1
  readiness.apply(refusing, named)
  assert.deepEqual(
    [readiness.isReady(recordOf(kept)), readiness.isReady(recordOf(lost))],
    [true, true],
    'loaded after all: resident, counted once',
  )
  readiness.apply(pageResidency(resident), named)
  assert.equal(readiness.isReady(recordOf(kept)), true, 'its refusal lifted, it stays counted')
})

// The opening's order: a root page given up before any page of its share is resident.
test('a root given up while nothing of its share is resident holds a state of its own: its sibling, come later, draws', () => {
  const { dag, root } = ruleRoot()
  const s = dag.structure
  const first = s.roots.find((p) => s.sources[p] >= 0)!
  const [kept, lost] = s.roots.filter((p) => s.sources[p] === s.sources[first])
  const { readiness, recordOf } = readinessOf(packDagSelection([root]))
  const refused = (page: number) => +(page === lost)
  readiness.apply({ ...pageResidency(new Uint8Array(dag.pages.length)), refused })
  assert.equal(readiness.heldShares, 1, 'given up, it holds a state of its own')
  const resident = new Uint8Array(dag.pages.length)
  resident[kept] = 1
  readiness.apply({ ...pageResidency(resident), refused }, changesOf(kept, kept + 1))
  assert.equal(readiness.isReady(recordOf(kept)), true, 'its sibling draws without it')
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
