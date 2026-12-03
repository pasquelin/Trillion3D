// A compaction's ranks (`rankMap.ts`): the order kept, the ranks let go dropped, each table follows
// it run by run — in place on the CPU, copied into a new table on the GPU —, and the packed pages
// follow their roots, from each one's old base to the end of those before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compactList,
  compactRuns,
  copyRuns,
  holdRanks,
  packedRenumbering,
  ranksHeldBy,
  renumberHeld,
  renumberKeys,
  renumberRanks,
  renumberingOf,
  type RankMap,
} from './rankMap.ts'

/** Six roots, the second and the fifth let go. */
const roots = () => renumberingOf(6, (old) => old !== 1 && old !== 4)

test('the ranks that stay keep their order, in runs', () => {
  const r = roots()
  assert.deepEqual(
    Array.from({ length: 7 }, (_, old) => r.of(old)),
    [0, -1, 1, 2, -1, 3, -1],
  )
  assert.equal(r.kept, 4)
  assert.deepEqual([...r.runs], [0, 0, 1, 2, 1, 2, 5, 3, 1])
  assert.equal(r.runCount, 3)
})

test("a root's packed pages follow it, from its old base to the end of those before it", () => {
  // Pages 2, 1, 3, 0, 2, 1: bases 0, 2, 3, 6, 6, 8.
  const pages = [2, 1, 3, 0, 2, 1],
    bases = [0, 2, 3, 6, 6, 8]
  const packed = packedRenumbering(roots(), bases, (old) => pages[old], 9)
  assert.deepEqual(
    Array.from({ length: 9 }, (_, old) => packed.of(old)),
    [0, 1, -1, 2, 3, 4, -1, -1, 5],
  )
  assert.equal(packed.kept, 6)
  assert.deepEqual(
    [...packed.runs],
    [0, 0, 2, 3, 2, 3, 8, 5, 1],
    'a run a root kept, none for a root of no page',
  )
})

test('a table follows in place, a list of ranks stays increasing, a map by rank follows', () => {
  const r = roots()
  const table = Float64Array.from([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
  compactRuns(table, r, 2)
  assert.deepEqual([...table.subarray(0, 8)], [0, 0, 2, 2, 3, 3, 5, 5])
  const list = ['a', 'b', 'c', 'd', 'e', 'f']
  compactList(list, r)
  assert.deepEqual(list, ['a', 'c', 'd', 'f'])
  const ranks = Int32Array.from([1, 2, 3, 5])
  assert.equal(renumberRanks(ranks, r), 3)
  assert.deepEqual([...ranks.subarray(0, 3)], [1, 2, 3])
  const byRank = new Map([
    [4, 'gone'],
    [5, 'last'],
    [0, 'first'],
  ])
  renumberKeys(byRank, r)
  assert.deepEqual([...byRank].sort(), [
    [0, 'first'],
    [3, 'last'],
  ])
})

test('a GPU table is copied run by run into its new one', () => {
  const copies: number[][] = []
  const encoder = {
    copyBufferToBuffer: (_from: GPUBuffer, at: number, _to: GPUBuffer, to: number, bytes: number) =>
      void copies.push([at, to, bytes]),
  } as unknown as Pick<GPUCommandEncoder, 'copyBufferToBuffer'>
  copyRuns(encoder, {} as GPUBuffer, {} as GPUBuffer, roots(), 64)
  assert.deepEqual(copies, [
    [0, 0, 64],
    [128, 64, 128],
    [320, 192, 64],
  ])
})

test("every table that holds a session's ranks follows its compaction, one a name", () => {
  const owner = {},
    heard: string[] = []
  holdRanks(owner, 'worlds', () => void heard.push('worlds'))
  holdRanks(owner, 'poses', () => void heard.push('poses'))
  holdRanks(owner, 'worlds', () => void heard.push('worlds again'))
  const map = { roots: roots(), packed: roots(), items: roots() } satisfies RankMap
  renumberHeld(owner, map)
  assert.deepEqual(heard, ['worlds again', 'poses'], 'one a name, the latest, in the first order')
  assert.deepEqual(ranksHeldBy(owner), ['worlds', 'poses'])
  assert.deepEqual(ranksHeldBy({}), [], "another session's none")
})
