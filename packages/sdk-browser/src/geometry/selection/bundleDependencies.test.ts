import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from './types.ts'
import { linkBundleDependencies } from './bundleDependencies.ts'
import { awaitedPages } from '../rows/page/pageSlots.ts'

const recs = (names: string[]) => names.map((url) => ({ url }) as PageRec)
/** `pages` linked as the records of a DAG whose page `k` lies in bundle `streams[k]`, bundle `b`
 *  listing the bundles `lists[b]`. */
const link = (pages: PageRec[], streams: number[], lists: number[][]) => {
  const bundles = lists.map((dependencies) => ({ dependencies }))
  linkBundleDependencies(bundles, pages, (index) => streams[index])
}

test("a record's dependencies are one record of each fetched bundle its bundle lists", () => {
  const pages = recs(['r', 'm', 'a', 'b'])
  link(pages, [0, 1, 2, 2], [[], [0], [0, 1]])
  const [r, m, a, b] = pages
  assert.deepEqual(r.dependencies, [])
  assert.deepEqual(m.dependencies, [r])
  assert.equal(a.dependencies, b.dependencies, 'one list per bundle, shared')
  assert.deepEqual(a.dependencies, [r, m])
  // A quantized geometry page is a slice of its bundle: its bundle is fetched and listed alike.
  const quantized = recs(['r', 'm'])
  quantized[0].geometryPage = {} as never
  link(quantized, [0, 1], [[], [0]])
  assert.deepEqual(quantized[1].dependencies, [quantized[0]])
})

test('a bundle listed that no record with a page lies in is refused by name, never left out', () => {
  // Bundle 1's one record has no page: left out, bundle 2's list would name bundle 0 alone, and a
  // vertex its pages name in bundle 1 would be read in another page.
  const pages = recs(['r', '', 'a'])
  assert.throws(
    () => link(pages, [0, 1, 2], [[], [0], [0, 1]]),
    /BUNDLE_DEPENDENCY_UNRECORDED: bundle 2 lists bundle 1/,
  )
})

test('a record with its bytes still awaits while a bundle it follows has none', () => {
  const pages = recs(['r', 'm', 'a'])
  link(pages, [0, 1, 2], [[], [0], [0, 1]])
  const [r, m, a] = pages
  r.array = a.array = new Uint32Array(1)
  assert.deepEqual(awaitedPages([r, a], []), [a], 'the parent outside the list is missing')
  m.array = new Uint32Array(1)
  assert.deepEqual(awaitedPages([r, a], []), [])
})
