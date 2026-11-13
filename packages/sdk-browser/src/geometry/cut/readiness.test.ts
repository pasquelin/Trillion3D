// The residency the cut rule reads: whole groups, closed upward, kept by difference.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ruleDag } from './cutRule.fixture.ts'
import { createCutReadiness } from './readiness.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'

const dag = ruleDag(64),
  s = dag.structure,
  pages = dag.pages.length

/** The definition, written the slow way: a group is ready when its members are resident and the
 *  group of each of its outputs is — an output nothing replaces standing for itself, with every
 *  root its group outputs. */
function reference(resident: Uint8Array) {
  const memo = new Map<number, boolean>()
  const group = (g: number): boolean => {
    if (!memo.has(g)) {
      let ready = true
      for (let i = s.childOffsets[g]; i < s.childOffsets[g + 1]; i++)
        ready &&= resident[s.children[i]] === 1
      for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++) {
        const o = s.outputs[i]
        ready &&= s.owners[o] < 0 ? resident[o] === 1 : group(s.owners[o])
      }
      memo.set(g, ready)
    }
    return memo.get(g)!
  }
  const root = (p: number) => {
    const g = s.sources[p]
    if (g < 0) return resident[p] === 1
    for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++)
      if (s.owners[s.outputs[i]] < 0 && resident[s.outputs[i]] !== 1) return false
    return true
  }
  const ready = Uint8Array.from({ length: pages }, (_, p) =>
    (s.owners[p] < 0 ? root(p) : group(s.owners[p])) ? 1 : 0,
  )
  const childless = (g: number) => s.childOffsets[g] === s.childOffsets[g + 1]
  const childReady = Uint8Array.from({ length: pages }, (_, p) =>
    s.sources[p] < 0 || childless(s.sources[p]) || group(s.sources[p]) ? 1 : 0,
  )
  return { ready, childReady }
}

type Readiness = ReturnType<typeof createCutReadiness>

/** The readiness read page by page. */
function dense(r: Readiness, pageCount = pages) {
  return {
    ready: Uint8Array.from({ length: pageCount }, (_, p) => (r.isReady(p) ? 1 : 0)),
    childReady: Uint8Array.from({ length: pageCount }, (_, p) => (r.isChildReady(p) ? 1 : 0)),
  }
}

test('kept by difference, readiness is the definition after every change', () => {
  const r = createCutReadiness(s)
  const resident = new Uint8Array(pages),
    next = lcgRandom(7)
  for (let step = 0; step < 200; step++) {
    const before = dense(r)
    // A handful of pages arrive or leave, in any order: parents after children included.
    for (let k = 0; k < 1 + Math.floor(next() * 6); k++) {
      const p = Math.floor(next() * pages)
      resident[p] ^= 1
      r.set(p, resident[p] === 1)
    }
    const toldPages = new Set<number>()
    r.settle((page) => toldPages.add(page))
    const want = reference(resident),
      got = dense(r)
    // What is told is all a host follows: every page that moved.
    for (let p = 0; p < pages; p++)
      if (before.ready[p] !== got.ready[p] || before.childReady[p] !== got.childReady[p])
        assert.ok(toldPages.has(p), `step ${step}: page ${p} moved and was not told`)
    assert.deepEqual(got.ready, want.ready, `step ${step}: ready`)
    assert.deepEqual(got.childReady, want.childReady, `step ${step}: childReady`)
  }
})

test('a missing page leaves its group, and every group below it, not ready', () => {
  const r = createCutReadiness(s)
  for (let p = 0; p < pages; p++) r.set(p, true)
  r.settle()
  const all = dense(r)
  assert.ok(
    all.ready.every((v) => v === 1) && all.childReady.every((v) => v === 1),
    'nothing waits once everything is resident',
  )
  // A cluster just under the roots leaves: its group-mates stop being drawable, and so does every
  // cluster whose group closes over it.
  const missing = dag.pages.findIndex(
    (p) => p.group !== null && s.owners[s.outputs[s.outputOffsets[p.group]]] < 0,
  )
  r.set(missing, false)
  const touched: number[] = []
  r.settle((page) => touched.push(page))
  const g = dag.pages[missing].group!
  for (let i = s.childOffsets[g]; i < s.childOffsets[g + 1]; i++)
    assert.equal(r.isReady(s.children[i]), false, 'the whole group is withheld')
  assert.ok(touched.length > s.childOffsets[g + 1] - s.childOffsets[g], 'groups below follow')
  const resident = new Uint8Array(pages).fill(1)
  resident[missing] = 0
  assert.deepEqual(dense(r).ready, reference(resident).ready)
})

test('without group links, each cluster stands for itself', () => {
  const r = createCutReadiness(undefined)
  r.set(1, true)
  r.settle()
  const got = dense(r, 3)
  assert.deepEqual([...got.ready], [0, 1, 0])
  assert.deepEqual([...got.childReady], [1, 1, 1])
})

test('the state follows the resident pages: none held, none kept', () => {
  const r = createCutReadiness(s)
  r.settle()
  assert.equal(r.hostBytes(), 0, 'nothing resident, nothing held')
  for (let p = 0; p < pages; p++) r.set(p, true)
  r.settle()
  assert.ok(r.hostBytes() > 0)
  for (let p = 0; p < pages; p++) r.set(p, false)
  r.settle()
  assert.equal(r.hostBytes(), 0, 'every page gone, every table released')
  assert.deepEqual(dense(r).childReady, reference(new Uint8Array(pages)).childReady)
})

test("an assembly's clusters over its instances' roots alone wait on no finer group", () => {
  // Group 0 merged instances' roots, none of them a cluster of this DAG: it outputs pages 0 and 1;
  // group 1 holds those and outputs the root, page 2.
  const assembly = {
    groupCount: 2,
    childOffsets: Int32Array.from([0, 0, 2]),
    children: Int32Array.from([0, 1]),
    outputOffsets: Int32Array.from([0, 2, 3]),
    outputs: Int32Array.from([0, 1, 2]),
    sources: Int32Array.from([0, 0, 1]),
    owners: Int32Array.from([1, 1, -1]),
    error: new Float64Array(2),
    sphere: new Float64Array(8),
    roots: [2],
  }
  const r = createCutReadiness(assembly)
  r.set(2, true)
  r.settle()
  // Their finer level is the instances, which draw themselves: the merged clusters draw only once
  // their own error no longer shows, whatever is resident above them.
  assert.deepEqual([0, 1, 2].map(r.isChildReady), [true, true, false])
  for (const p of [0, 1]) r.set(p, true)
  r.settle()
  assert.deepEqual([0, 1, 2].map(r.isChildReady), [true, true, true])
})

// A group's roots stand in together: their readiness moves when the last arrives or the first leaves,
// however many of them moved (the first frame of a whole scene's roots held the page for seconds), and
// whether the group that made them is ready or not: here it waits on a child of its own.
test('the roots of one group are told when they come to stand in and when they stop, not for each that moved', () => {
  const roots = 2000,
    child = roots
  const structure = {
    groupCount: 1,
    childOffsets: Int32Array.from([0, 1]),
    children: Int32Array.from([child]),
    outputOffsets: Int32Array.from([0, roots]),
    outputs: Int32Array.from({ length: roots }, (_, page) => page),
    sources: new Int32Array(roots + 1).fill(0, 0, roots).fill(-1, roots),
    owners: new Int32Array(roots + 1).fill(-1).fill(0, roots),
    error: new Float64Array(1),
    sphere: new Float64Array(4),
    roots: Array.from({ length: roots }, (_, page) => page),
  }
  const readiness = createCutReadiness(structure)
  // A page may be told twice, as a root and as the group's output: never once per root that moved.
  const told = () => {
    const toldPages = new Set<number>()
    let calls = 0
    readiness.settle((page) => {
      calls++
      toldPages.add(page)
    })
    assert.ok(calls <= 2 * (roots + 1), `${calls} calls`)
    return toldPages.size
  }
  for (let page = 1; page < roots; page++) readiness.set(page, true)
  assert.equal(told(), 0, 'one is missing: none reads otherwise')
  assert.equal(readiness.isReady(1), false)
  readiness.set(0, true)
  assert.equal(told(), roots, 'the last arrived: each of them, the group still waiting')
  for (let page = 0; page < roots; page++) assert.equal(readiness.isReady(page), true)
  assert.equal(readiness.isChildReady(0), false, 'the group that made them is not ready')
  readiness.set(child, true)
  assert.equal(told(), roots + 1, 'the group is ready: its child and its outputs')
  assert.equal(readiness.isChildReady(0), true)
  readiness.set(7, false)
  readiness.set(8, false)
  assert.equal(told(), roots + 1, 'the first left: each of them, and the group')
  assert.equal(readiness.isReady(1), false, 'a root gone is read by its siblings')
  readiness.set(7, true)
  assert.equal(told(), 0, 'another still missing: none reads otherwise')
})

// Load at best: a root whose bytes never come — its page refused at open, its install failed for
// good, its HLOD bundle's read given up — is left out, and the readable rest stands in without it.
test('a root given up for good holds its sibling roots back no longer, and holds them again once taken back', () => {
  // One group of no member outputs roots 0 and 1, as an HLOD actor's roots joined (`worldHlod.ts`).
  const joined = {
    groupCount: 1,
    childOffsets: Int32Array.from([0, 0]),
    children: new Int32Array(0),
    outputOffsets: Int32Array.from([0, 2]),
    outputs: Int32Array.from([0, 1]),
    sources: Int32Array.from([0, 0]),
    owners: Int32Array.from([-1, -1]),
    error: new Float64Array(1),
    sphere: new Float64Array(4),
    roots: [0, 1],
  }
  const r = createCutReadiness(joined)
  const settled = () => {
    const toldPages = new Set<number>()
    r.settle((page) => toldPages.add(page))
    return { ready: [r.isReady(0), r.isReady(1)], told: toldPages.has(0) }
  }
  r.set(0, true)
  assert.deepEqual(settled().ready, [false, false], 'its sibling may still come: it waits')
  assert.equal(r.refuse(1, true), true)
  assert.deepEqual(settled(), { ready: [true, false], told: true }, 'given up: the rest draws')
  assert.equal(r.refuse(1, true), false, 'given up once')
  assert.deepEqual(settled(), { ready: [true, false], told: false })
  r.refuse(1, false)
  assert.deepEqual(settled(), { ready: [false, false], told: true }, 'taken back: it is waited for')
  r.set(1, true)
  assert.deepEqual(settled().ready, [true, true])
  // Given up while resident — its bytes came after all —, it stands once, not twice.
  r.refuse(1, true)
  r.refuse(1, false)
  r.set(0, false)
  r.set(0, true)
  assert.deepEqual(settled().ready, [true, true])
  r.set(1, false)
  assert.deepEqual(settled().ready, [false, false], 'gone and not given up: waited for again')
  r.set(0, false)
  r.settle()
  assert.equal(r.holdsNothing(), true)
  r.refuse(1, true)
  r.settle()
  assert.equal(r.holdsNothing(), false, 'a page given up is state of its own')
})
