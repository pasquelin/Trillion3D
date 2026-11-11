// The retained cut carries the bundles each of its pages is installed after, each rank's once
// whatever the placements of its pages, and a later image that keeps fewer lets the others go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { kernelRanks } from './hostRanks.fixture.ts'

const URLS = Array.from({ length: 40 }, (_, rank) => `r${rank}`)

test('the retained cut carries the bundles it is installed after, each placement of a page once', () => {
  const ranked = (requestIndex: number, dependencies?: { requestIndex: number }[]) => ({
    requestIndex,
    dependencies,
  })
  // `a` follows `r` and `m`, which follows `z`: `m` is marked first as a bundle of `a`, then as a
  // page of the cut, which brings its own bundle.
  const r = ranked(0),
    z = ranked(5),
    m = ranked(1, [z]),
    a = ranked(2, [r, m]),
    q = ranked(3),
    b = ranked(4, [q])
  const byNumber = (x: number, y: number) => x - y
  // The packed pages: r, z, m, a, q, b.
  const ranks = kernelRanks(URLS.length, [r, z, m, a, q, b], [], URLS)
  // Three placements of `a` and `b`, then `m` itself.
  const first = ranks.frame({ shown: [], cut: [3, 5, 3, 5, 3, 2] })
  assert.deepEqual(first.held.sort(byNumber), [0, 1, 2, 3, 4, 5])
  // The next image keeps `b` alone: its bundle stays, the others leave.
  const { exited, held } = ranks.frame({ shown: [], cut: [5, 5] })
  assert.deepEqual(
    [held.sort(byNumber), exited.sort(byNumber)],
    [
      [3, 4],
      [0, 1, 2, 5],
    ],
  )
  ranks.release()
})
