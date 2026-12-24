// The table from an object of the field's object grid to its placement in the surface atlas (`hitInstances.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { createInstanceWords, instanceWordCount } from './hitInstances.ts'

/** The word of an instance with no placement. */
const NO_PLACEMENT = 0xffffffff

/** A root of the cut, or an HLOD cell's stand-in of id `standIn` for the world root at `standsFor`: the world is of no matter here. */
const root = (standsFor?: number, standIn?: number): TrackedRoot => ({
  world: { elements: [] },
  ...(standsFor === undefined ? {} : { standsFor }),
  ...(standIn === undefined ? {} : { standIn }),
})

/** The words the table `make` makes of the placements `held` — each its number and its root, or its roots — over `rankOf`, the roots of the
 *  field's scene `listed`: the placement of each rank, then of each stand-in, then the rank each stand-in stands for. */
function table(
  held: [number, TrackedRoot | TrackedRoot[]][],
  rankOf: (root: TrackedRoot) => number | undefined,
  make = createInstanceWords(),
  listed: readonly TrackedRoot[] = [],
) {
  const roots = new Map(held)
  const words = make(roots.keys(), (placement) => [roots.get(placement)!].flat(), rankOf, listed)
  const [ranks, standIns] = [words[0]!, words[1]!]
  return {
    words,
    ranks: [...words.subarray(2, 2 + ranks)],
    standIns: [...words.subarray(2 + ranks, 2 + ranks + standIns)],
    poses: [...words.subarray(2 + ranks + standIns, 2 + ranks + 2 * standIns)],
  }
}

test('a placement is told by the rank of its root, an instance with none by no placement', () => {
  const [a, b] = [root(), root()]
  const ranks = new Map([
    [a, 0],
    [b, 2],
  ])
  const told = table(
    [
      [7, a],
      [4, b],
    ],
    (r) => ranks.get(r),
  )
  assert.deepEqual(told.ranks, [7, NO_PLACEMENT, 4])
  assert.deepEqual(told.standIns, [])
})

test('every root that stands as a placement is told it: a hit of any primitive of its mesh finds its imprints', () => {
  const [a, b, c] = [root(), root(), root()]
  const ranks = new Map([
    [a, 0],
    [b, 1],
    [c, 3],
  ])
  const { ranks: listed } = table(
    [
      [9, [a, b]],
      [4, c],
    ],
    (r) => ranks.get(r),
  )
  assert.deepEqual(listed, [9, 9, NO_PLACEMENT, 4])
})

test('a root the field’s scene does not hold has no rank, and is not told', () => {
  const { words } = table([[1, root()]], () => undefined)
  assert.deepEqual([words[0], words[1]], [0, 0])
})

test('the stand-ins of an HLOD cell’s actors are told by their own rank and their own id, never by the world’s root they stand for', () => {
  // A placement of its own at rank 0, the root of the world DAG at rank 1, three cells' stand-ins after the cut's roots.
  const [own, ...standIns] = [root(), root(1, 0), root(1, 1), root(1, 2)]
  const ranks = new Map([[own, 0], ...standIns.map((stand, at) => [stand, 2 + at] as const)])
  const told = table(
    [
      [2, own],
      [5, standIns[0]!],
      [6, standIns[1]!],
      [8, standIns[2]!],
    ],
    (r) => ranks.get(r),
  )
  // The world's root has no placement: the objects of the field and the triangles each name their stand-in.
  assert.deepEqual(told.ranks, [2, NO_PLACEMENT, 5, 6, 8])
  assert.deepEqual(told.standIns, [5, 6, 8])
})

test('an id two placements answer to is told no placement; the roots of one placement that share it, that placement', () => {
  const shared = [root(1, 0), root(1, 0)]
  assert.deepEqual(table([[6, shared]], () => undefined).standIns, [6])
  assert.deepEqual(
    table(
      [
        [6, shared[0]!],
        [7, shared[1]!],
      ],
      () => undefined,
    ).standIns,
    [NO_PLACEMENT],
  )
})

// Mutant: the sections or the words made anew each table; or kept at module scope, past the maker's table.
test('a maker writes each table over the same array once warm, the words past its count none; a larger one grows it, the next maker its own', () => {
  const make = createInstanceWords()
  const first = table([[3, root()]], () => 1, make)
  const again = table([[5, root()]], () => 0, make)
  assert.equal(again.words, first.words, 'the warm array, written over')
  assert.deepEqual(again.ranks, [5])
  assert.ok(again.words.subarray(instanceWordCount(again.words)).every((w) => w === NO_PLACEMENT))
  const grown = table([[3, root()]], () => 40, make)
  assert.notEqual(grown.words, first.words)
  assert.deepEqual([grown.ranks.length, grown.ranks[40]], [41, 3])
  assert.deepEqual(
    table([[3, root()]], () => 0, make).ranks,
    [3],
    'nothing of the larger table left',
  )
  assert.notEqual(table([[3, root()]], () => 1).words, first.words, 'another maker, another array')
})

// Mutant: a stand-in's poses read at its own id, which names no placement of the poses (#1342).
test('every stand-in of the roots is told the rank of the root it stands for, held by a placement or not; one the roots do not hold, none', () => {
  const standIns = [root(1, 0), root(1, 3), root(4, 1)]
  const told = table([[6, standIns[0]!]], () => undefined, createInstanceWords(), [
    root(),
    ...standIns,
  ])
  assert.deepEqual(told.standIns, [6, NO_PLACEMENT, NO_PLACEMENT, NO_PLACEMENT])
  assert.deepEqual(told.poses, [1, 4, NO_PLACEMENT, 1])
  assert.equal(instanceWordCount(told.words), 2 + 4 + 4)
})
