// The placements a whole read of the roots wants are told apart as their text keys told them
// apart (`placedIndex.ts`): the same mesh and tile, in an instance of the world DAG the same
// instance, and each of the sixteen numbers of the world spelled alike in decimal — `-0` as `0`,
// every `NaN` as `NaN`, a number missing as nothing. The oracle is that key, as the tables spelled
// it (`objectTrackerHead.fixture.ts`): two placements are one exactly where their keys are one,
// and a read lists, links and hands out what a table keyed by them would. A read after a peak of
// roots works the buckets of what it lists alone, in the arrays the peak left.
import { lcgWord } from '../../../../math/src/sequence/seeded.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { TrackedRoot } from './objectTable.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { keyAt } from './objectTrackerHead.fixture.ts'
import {
  beginRead,
  createPlacedIndex,
  endRead,
  firstRank,
  listPlaced,
  placedAt,
  rootsOfPlaced,
  type PlacedIndex,
} from './placedIndex.ts'

/** The identity as a plain array: the worlds told apart are arrays and typed arrays both. */
const IDENTITY = Array.from(IDENTITY_MATRIX4)

/** A `NaN` of another payload, as a buffer may hold one. */
const OTHER_NAN = new Float64Array(Uint32Array.of(1, 0x7ff00000).buffer)[0]

/** Numbers whose spellings meet or part: zeros of both signs, `NaN`s, numbers of one spelling
 *  written two ways, neighbours that part in the last digit, a float32's double. */
const NUMBERS = [0, -0, 1, -1, NaN, OTHER_NAN, Infinity, -Infinity, 0.1, 0.3, 1e21, 1e-7, 5e-324]
NUMBERS.push(0.1 + 0.2, 0.30000000000000004, Math.fround(0.1), 1 + Number.EPSILON)
NUMBERS.push(Number.MAX_VALUE, 2 ** 53, 2 ** 53 + 2)

/** A field of `mesh`, of `tile`, an HLOD cell's where `hlodCell` says so. */
function fieldOf(mesh: number, tile?: number, hlodCell = false) {
  return { mesh, tile, hlodCell } as unknown as MeshField
}

/** A root at the world `elements`, in instance `instance` of the world DAG. */
function rootOf(elements: ArrayLike<number>, instance?: number): TrackedRoot {
  return { world: { elements }, instance }
}

/** Whether `a` and `b`, listed in one read, are one placement, and whether a placement held of
 *  `b` at its world finds `a`'s. */
function told(a: [MeshField, TrackedRoot], b: [MeshField, TrackedRoot]) {
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  beginRead(index, [a[1], b[1]])
  listPlaced(index, 0, a[0])
  listPlaced(index, 1, b[0])
  const one = index.count === 1
  endRead(index)
  beginRead(index, [a[1]])
  listPlaced(index, 0, a[0])
  const found = placedAt(index, b[0], b[1], b[1].world.elements) === 0
  endRead(index)
  return [one, found]
}

test('two worlds are one where each of their numbers spells alike, and only there', () => {
  const worlds: ArrayLike<number>[] = [IDENTITY.slice(0, 15), Float32Array.from(IDENTITY)]
  for (const at of [3, 12]) {
    for (const value of NUMBERS) {
      const world = IDENTITY.slice()
      world[at] = value
      worlds.push(world, Float64Array.from(world))
    }
  }
  const field = fieldOf(0)
  let pairs = 0
  let met = 0
  for (const a of worlds) {
    for (const b of worlds) {
      const one = keyAt(field, rootOf(a), a) === keyAt(field, rootOf(b), b)
      assert.deepEqual(told([field, rootOf(a)], [field, rootOf(b)]), [one, one], `${a} | ${b}`)
      pairs++
      if (one) met++
    }
  }
  assert.ok(met > worlds.length && met < pairs / 4, `${met} of ${pairs} pairs one`)
})

test('what is placed is one where mesh, tile and, in the world DAG, instance spell alike', () => {
  const placed = [
    fieldOf(0),
    fieldOf(0, 0),
    fieldOf(-0, 0),
    fieldOf(0, 1),
    fieldOf(1),
    fieldOf(NaN),
    fieldOf(NaN, 0),
    fieldOf(0, undefined, true),
    fieldOf(0, 0, true),
    fieldOf(1, 0, true),
  ]
  const instances = [undefined, 0, -0, 1, NaN]
  const pool: [MeshField, TrackedRoot][] = []
  for (const field of placed) {
    for (const instance of instances) pool.push([field, rootOf(IDENTITY, instance)])
  }
  let met = 0
  for (const a of pool) {
    for (const b of pool) {
      const keyA = keyAt(a[0], a[1], IDENTITY)
      const keyB = keyAt(b[0], b[1], IDENTITY)
      assert.deepEqual(told(a, b), [keyA === keyB, keyA === keyB], `${keyA} | ${keyB}`)
      if (keyA === keyB) met++
    }
  }
  assert.ok(met > pool.length, `${met} pairs one`)
})

/** One of `list`, as `word` draws it. */
function pickOf<T>(word: () => number, list: readonly T[]) {
  return list[word() % list.length]
}

test('a read lists, links and hands out what a table keyed by the text would', () => {
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  const placed = [fieldOf(0), fieldOf(0, 0), fieldOf(0, 1), fieldOf(2), fieldOf(2, 0, true)]
  for (const seed of [3, 17, 99, 2024]) {
    const word = lcgWord(seed)
    for (let read = 0; read < 40; read++) {
      const count = 1 + (word() % 300)
      const roots = Array.from({ length: count }, () => {
        const world = IDENTITY.slice()
        world[12] = pickOf(word, NUMBERS)
        world[13] = word() % 6
        const elements = word() % 4 ? world : Float32Array.from(world)
        return rootOf(elements, pickOf(word, [undefined, 0, 1]))
      })
      const things = roots.map(() => pickOf(word, placed))
      // The table keyed by the text: each key's first root and thing, the ranks of its roots.
      const keyed = new Map<string, { rank: number; field: MeshField; ranks: number[] }>()
      beginRead(index, roots)
      for (let rank = 0; rank < count; rank++) {
        const key = keyAt(things[rank], roots[rank], roots[rank].world.elements)
        const same = keyed.get(key)
        if (same) same.ranks.push(rank)
        else keyed.set(key, { rank, field: things[rank], ranks: [rank] })
        listPlaced(index, rank, things[rank])
      }
      assert.equal(index.count, keyed.size, `seed ${seed}, read ${read}: as many placements`)
      // Placements held, each of a thing at a world, claim theirs in turn, as a table's deletes do.
      for (let held = 0; held < count; held++) {
        const by = pickOf(word, roots)
        const thing = pickOf(word, placed)
        const key = keyAt(thing, by, by.world.elements)
        const same = keyed.get(key)
        const at = placedAt(index, thing, by, by.world.elements)
        assert.equal(at < 0 ? -1 : firstRank(index, at), same ? same.rank : -1, `held ${held}`)
        if (at < 0) continue
        assert.equal(index.placed[at], same!.field, 'what its first root places')
        assert.deepEqual(
          rootsOfPlaced(index, at, []).map((root) => roots.indexOf(root)),
          same!.ranks,
          'its roots, in order',
        )
        if (word() % 2) continue
        index.claimed[at] = 1
        keyed.delete(key)
      }
      const left: number[] = []
      for (let at = 0; at < index.count; at++) {
        if (!index.claimed[at]) left.push(firstRank(index, at))
      }
      const unclaimed = [...keyed.values()].map((same) => same.rank)
      assert.deepEqual(left, unclaimed, 'those left, in order')
      endRead(index)
      assert.equal(index.placed.filter((thing) => thing !== undefined).length, 0, 'let go')
    }
  }
})

test('the roots of a placement: the list held where it is the same, else a new one', () => {
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  const field = fieldOf(0)
  const roots = [rootOf(IDENTITY), rootOf(IDENTITY.slice()), rootOf(IDENTITY.slice())]
  beginRead(index, roots)
  for (let rank = 0; rank < roots.length; rank++) listPlaced(index, rank, field)
  const held = roots.slice()
  assert.equal(rootsOfPlaced(index, 0, held), held, 'the same roots: the same list')
  assert.deepEqual(rootsOfPlaced(index, 0, held.slice(0, 2)), roots, 'one more: a new list')
  const reordered = [roots[1], roots[0], roots[2]]
  assert.notEqual(rootsOfPlaced(index, 0, reordered), reordered, 'reordered: a new list')
  endRead(index)
})

/** The world `x` metres along. */
function along(x: number) {
  const world = IDENTITY.slice()
  world[12] = x
  return world
}

/** How many placements a read of `roots`, each placing `field`, lists; the read ended. */
function placementsRead(
  index: PlacedIndex<MeshField, TrackedRoot>,
  roots: readonly TrackedRoot[],
  field: MeshField,
) {
  beginRead(index, roots)
  for (let rank = 0; rank < roots.length; rank++) listPlaced(index, rank, field)
  const { count } = index
  endRead(index)
  return count
}

/** The arrays an index keeps. */
const arraysOf = (index: PlacedIndex<MeshField, TrackedRoot>) => [
  index.buckets,
  index.hashes,
  index.chained,
  index.first,
  index.last,
  index.claimed,
  index.ranks,
  index.next,
]

test('after a peak, a read writes the buckets of what it lists alone, and makes nothing', () => {
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  const field = fieldOf(0)
  const peak = Array.from({ length: 100_000 }, (_, x) => rootOf(along(x)))
  assert.equal(placementsRead(index, peak, field), peak.length, 'a placement a root at the peak')
  // Eight roots of the peak's, the last two at one world.
  const few = [...peak.slice(0, 7), rootOf(along(6))]
  assert.equal(placementsRead(index, few, field), 7, 'the last two one placement')
  const kept = arraysOf(index)
  // Every bucket marked -2, which names no placement as -1 does: a read that empties a bucket it
  // did not write takes its mark away.
  index.buckets.fill(-2)
  assert.equal(placementsRead(index, few, field), 7, 'the same placements over the marks')
  let written = 0
  for (const head of index.buckets) if (head !== -2) written++
  assert.ok(written <= 7, `${written} of ${index.buckets.length} buckets written for 7 placements`)
  arraysOf(index).forEach((array, k) => assert.equal(array, kept[k], `array ${k}: none made`))
})
