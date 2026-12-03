// The worlds the host sends the cut: each root's world in single precision, whatever the
// eye — each cut takes its eye off them as it reads them (`../shader/worldPoseWgsl.ts`). Whether a pose moved is read
// against them bit for bit: a pose left alone reads unmoved, one changed past single precision
// moved, a NaN never unmoved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rootWorlds, rootWorldsMoved } from './packWorlds.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import type { DagRoot } from '../types.ts'

const rootsOf = (worlds: Float64Array[]) =>
  worlds.map((elements) => ({ world: { elements } }) as unknown as DagRoot)

/** Worlds in double, of magnitudes from the millimetre to far beyond single precision. */
function randomWorlds(next: () => number, count: number) {
  return Array.from({ length: count }, () =>
    Float64Array.from({ length: 16 }, () => (next() - 0.5) * 10 ** Math.floor(next() * 12 - 3)),
  )
}

test('the worlds sent are each root world in single precision', () => {
  const next = lcgRandom(918)
  const roots = rootsOf(randomWorlds(next, 30)),
    worlds = new Float32Array(30 * 16)
  rootWorlds(worlds, roots)
  roots.forEach((root, w) =>
    assert.deepEqual(
      [...worlds.subarray(w * 16, w * 16 + 16)],
      [...Float32Array.from(root.world.elements)],
    ),
  )
})

test('the roots named are the only ones written, at their own offsets', () => {
  const roots = rootsOf(randomWorlds(lcgRandom(77), 9)),
    worlds = new Float32Array(9 * 16).fill(7)
  rootWorlds(worlds, roots, Int32Array.of(1, 4, 8))
  roots.forEach((root, w) =>
    assert.deepEqual(
      [...worlds.subarray(w * 16, w * 16 + 16)],
      w === 1 || w === 4 || w === 8
        ? [...Float32Array.from(root.world.elements)]
        : Array(16).fill(7),
    ),
  )
})

test('a pose left alone reads unmoved, one changed past single precision moved', () => {
  const next = lcgRandom(1831)
  let visible = 0
  for (let round = 0; round < 200; round++) {
    const roots = rootsOf(randomWorlds(next, 1 + Math.floor(next() * 40)))
    const sent = new Float32Array(roots.length * 16)
    rootWorlds(sent, roots)
    const into = new Int32Array(roots.length)
    assert.deepEqual([...rootWorldsMoved(sent, roots, into)], [], `round ${round}`)
    const rank = Math.floor(next() * roots.length),
      world = roots[rank].world.elements as Float64Array,
      at = Math.floor(next() * 16)
    world[at] = world[at] * 2 + 1
    const fresh = new Float32Array(sent.length)
    rootWorlds(fresh, roots)
    const seen = fresh.some((value, i) => value !== sent[i])
    assert.deepEqual([...rootWorldsMoved(sent, roots, into)], seen ? [rank] : [], `element ${at}`)
    if (seen) visible++
  }
  assert.ok(visible > 100, 'most changes reach single precision')
})

test('a NaN pose never reads unmoved; no root never moved', () => {
  const roots = rootsOf([Float64Array.from({ length: 16 }, (_, i) => (i === 13 ? NaN : i))])
  const sent = new Float32Array(16)
  rootWorlds(sent, roots)
  const into = new Int32Array(1)
  assert.deepEqual([...rootWorldsMoved(sent, roots, into)], [0])
  assert.deepEqual([...rootWorldsMoved(sent, [], into)], [])
})

test('a root that is not sixteen numbers, or past the end, answers as a typed set does', () => {
  const worlds = new Float32Array(32).fill(7)
  rootWorlds(worlds, [{ world: { elements: Float64Array.of(1, 2) } }] as never)
  assert.deepEqual([...worlds.slice(0, 3)], [1, 2, 7])
  assert.throws(
    () => rootWorlds(new Float32Array(8), [{ world: { elements: new Float64Array(16) } }] as never),
    RangeError,
  )
})
