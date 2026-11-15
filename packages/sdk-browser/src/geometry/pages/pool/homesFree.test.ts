// The homes a pool holding the catalogue lets go (`freeHomes`) are holes the homes joining after them
// take, first fit (`extendHomes`): holes beside each other are one, the holes at the span's end are
// given back, and a streaming page let go and another of its width joined leave the span as it was.
// Where a home was never let go, every source joined after another was let go took bytes behind all
// the others: a cell of an assembly merged again and again grew the pool by its pages each time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { copyHomes, extendHomes, freeHomes, joinedSpan, pageHomes } from './homes.ts'

const widths = (entries: [string, number][]) => new Map(entries)
const spans = (homes: NonNullable<ReturnType<typeof pageHomes>>) =>
  Object.fromEntries([...homes.homes].map(([unit, { offset, bytes }]) => [unit, [offset, bytes]]))

test('a home let go is a hole the next homes take, first fit, holes joined and the tail given back', () => {
  const homes = pageHomes(
    widths([
      ['a', 16],
      ['b', 8],
      ['c', 24],
      ['d', 8],
    ]),
  )!
  assert.equal(homes.bytes, 56)
  freeHomes(homes, ['b'])
  assert.deepEqual([homes.bytes, homes.holes], [56, [{ offset: 16, bytes: 8 }]], 'b a hole')
  extendHomes(homes, widths([['e', 4]]))
  assert.deepEqual(spans(homes).e, [16, 4], 'e in the first hole that holds it')
  assert.deepEqual(homes.holes, [{ offset: 20, bytes: 4 }], 'what e left of it')
  freeHomes(homes, ['c', 'e'])
  assert.deepEqual(homes.holes, [{ offset: 16, bytes: 32 }], 'e, its rest and c: one hole')
  extendHomes(homes, widths([['f', 40]]))
  assert.deepEqual([spans(homes).f, homes.bytes], [[56, 40], 96], 'no hole holds f: behind')
  freeHomes(homes, ['f', 'd'])
  assert.deepEqual(
    [homes.bytes, homes.holes],
    [16, []],
    'the holes at the end given back: the span ends at a',
  )
})

test('a streaming page let go and another of its width joined leave the span as it was', () => {
  const homes = pageHomes(
    widths([
      ['x', 12],
      ['cell0', 40],
      ['y', 8],
    ]),
  )!
  for (let merge = 1; merge <= 8; merge++) {
    freeHomes(homes, [`cell${merge - 1}`])
    extendHomes(homes, widths([[`cell${merge}`, merge % 2 ? 36 : 40]]))
    assert.equal(homes.bytes, 60, `merge ${merge}: the span of the first`)
  }
  const copy = copyHomes(homes)
  freeHomes(copy, ['x'])
  assert.deepEqual([homes.bytes, homes.holes?.length], [60, 0], 'a copy is freed apart')
})

// Behaviour: the span a layout question asks (`joinedSpan`) is the one a copy freed and extended
// spans, holes taken first fit, a page let go and joined again laid anew, and the homes it is asked
// of are left as they were. Mutant: a page let go and joined again wider, found at its old home, is
// refused as outgrown.
test('the span the homes would take joined is the copy’s, the homes left as they were', () => {
  const homes = pageHomes(
    widths([
      ['a', 16],
      ['b', 8],
      ['c', 24],
      ['d', 8],
    ]),
  )!
  freeHomes(homes, ['b'])
  const before = { ...spans(homes) },
    holes = structuredClone(homes.holes)
  const cases: [Set<string>, Map<string, number> | undefined][] = [
    [new Set(['c']), widths([['e', 4]])],
    [new Set(['d']), widths([['e', 40]])],
    [new Set(['a', 'c']), widths([['a', 16]])],
    [new Set(['c']), widths([['c', 28]])],
    [new Set(['a', 'c', 'd']), undefined],
  ]
  for (const [freed, joined] of cases) {
    const copy = copyHomes(homes)
    freeHomes(copy, freed)
    if (joined) extendHomes(copy, joined)
    assert.equal(joinedSpan(homes, freed, joined), copy.bytes, `${[...freed]} freed`)
  }
  assert.deepEqual([spans(homes), homes.holes], [before, holes], 'the homes as they were')
  const fresh = widths([
    ['a', 8],
    ['b', 12],
  ])
  assert.equal(joinedSpan(undefined, new Set(), fresh), 20, 'no homes')
  assert.throws(() => joinedSpan(homes, new Set(), widths([['a', 20]])), /PAGE_HOME_OUTGROWN/)
})
