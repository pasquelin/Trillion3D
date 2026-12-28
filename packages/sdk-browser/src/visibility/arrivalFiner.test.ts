// The finer pages of a mesh that arrives (`../geometry/cluster/clusterResidency.ts`, `arrivalOf`): a
// near mesh draws them in its root's place, so they take its root's stamp (#1859).
import test from 'node:test'
import assert from 'node:assert/strict'
import { ARRIVAL_HELD_SECONDS, arrivalWord } from './arrival.ts'
import { infoTarget, page } from './arrival.fixture.ts'
import { CLUSTER_INFO, CLUSTER_INFO_WORDS } from '../geometry/dag/info/clusterInfoLayout.ts'
import { createClusterState } from '../geometry/cluster/clusterState.ts'
import { residencyOf } from '../geometry/cluster/clusterResidency.fixture.ts'

const LEAF = 0,
  ROOT = 1,
  OTHER = 2

/** The arrival word of each page of a mesh of a leaf and two roots, its pages landed as `steps` say,
 *  in seconds after ten and in the journal's order; the image is veiled until `shown`. */
function landed(steps: readonly (readonly [number, ...number[]])[], shown = 0) {
  const pages = [
    page('leaf', { parentError: 0.1 }),
    page('root', { parentError: null }),
    page('other', { parentError: null }),
  ]
  const slots = pages.map(() => -1)
  let clock = 10
  const clusters = createClusterState(
    pages,
    undefined,
    (address) => slots[pages.findIndex(({ url }) => address.includes(url))],
  )
  const { words, device } = infoTarget(pages.length)
  const target = {
    device,
    // One packing's shifts and one buffer: others would say the cut was made again.
    infoShift: new Uint32Array(1),
    buffer: { size: words.byteLength } as GPUBuffer,
    placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
    measure() {},
  }
  const blank = () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 })
  const residency = residencyOf(pages, clusters, blank, {
    target: () => target,
    arrives: (rec) => clock >= 10 + shown && rec.parentError === null,
    clock: () => clock,
  })
  residency.sync()
  for (const [at, ...land] of steps) {
    clock = 10 + at
    for (const n of land) {
      slots[n] = n
      clusters.touchPage(n)
    }
    residency.sync()
  }
  return pages.map((_, n) => words[n * CLUSTER_INFO_WORDS + CLUSTER_INFO.at.arrival])
}

const STAMP = arrivalWord(10, false)

test('a finer page that lands with its root, or while its dither runs, takes its stamp', () => {
  assert.deepEqual(landed([[0, LEAF, ROOT]]), [STAMP, STAMP, 0], 'together: nothing pops')
  assert.deepEqual(
    landed([
      [0, ROOT],
      [0.1, LEAF],
    ]),
    [STAMP, STAMP, 0],
    'during the dither: the share goes on',
  )
})

test('a finer page that replaces a row shown whole appears at once', () => {
  const late = landed([
    [0, ROOT],
    [ARRIVAL_HELD_SECONDS, LEAF],
  ])
  assert.equal(late[LEAF], 0, 'the dither ran')
  // The first root was drawn whole with the first image; the second is the one that arrives.
  const beside = landed(
    [
      [0, ROOT],
      [1, OTHER],
      [1.05, LEAF],
    ],
    1,
  )
  assert.deepEqual(beside, [0, 0, arrivalWord(11, false)], 'no hole where the first root stood')
})

test('the records of a mesh are walked once a sync, however many of its roots land', () => {
  // A flat cut: every page is a root, the last one shown before the others land.
  const pages = Array.from({ length: 40 }, (_, n) => page(`flat${n}`, { parentError: null }))
  const slots = pages.map(() => -1)
  let clock = 0,
    walks = 0
  const clusters = createClusterState(
    pages,
    undefined,
    (address) => slots[pages.findIndex(({ url }) => address === url)],
  )
  const counted = new Proxy(pages, {
    get(list, key) {
      if (key === 'length') walks++
      return Reflect.get(list, key)
    },
  })
  const { device } = infoTarget(pages.length)
  const target = {
    device,
    infoShift: new Uint32Array(1),
    buffer: { size: pages.length * CLUSTER_INFO_WORDS * 4 } as GPUBuffer,
    placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
    measure() {},
  }
  const blank = () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 })
  const residency = residencyOf(pages, clusters, blank, {
    roots: [{ pages: counted }],
    target: () => target,
    arrives: () => clock > 0,
    clock: () => clock,
  })
  const land = (...ranks: number[]) => {
    for (const n of ranks) {
      slots[n] = n
      clusters.touchPage(n)
    }
    walks = 0
    residency.sync()
    return walks
  }
  land(39)
  clock = 1
  const one = land(0)
  assert.equal(land(...Array.from({ length: 30 }, (_, n) => n + 1)), one, 'thirty roots as one')
})
