// The pages of an HLOD actor follow its slot (`../dag/runtime/runtimeSeats.ts`): resident nowhere
// while it has none, whatever the pool holds; read from its cluster records once it is seated; let go,
// records and classes, as it leaves — a page given up for good with them —, then written where the
// next slot lies.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { UNSEATED } from '../selection/placements.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'
import { createClusterState } from './clusterState.ts'
import { residencyOf } from './clusterResidency.fixture.ts'

const page = (url: string) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {} }) as unknown as PageRec

/** A root of one page and an actor of two, `actor0` in the pool and `actor1` given up for good,
 *  over four cluster records: the actor's slot is at 1 or at 2. */
function seated() {
  const pages = ['root', 'actor0', 'actor1'].map(page),
    clusters = createClusterState(pages, undefined, (url) => (url === 'actor1' ? -1 : 0)),
    classes = createPresentClasses(),
    moved = new Map<number, number>()
  const bufferOf = () => ({ size: 4 * CLUSTER_INFO_BYTES }) as GPUBuffer
  let held = false,
    buffer = bufferOf(),
    infoShift = Uint32Array.from([0, UNSEATED])
  const written: number[] = [],
    told = [] as number[],
    into = new Set<GPUBuffer>()
  const residency = residencyOf(
    pages,
    clusters,
    () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 3, clocks: 0 }),
    {
      classes,
      roots: [{ pages: pages.slice(0, 1) }, { pages: pages.slice(1) }],
      refused: ({ url }) => url === 'actor1',
      target: () => ({
        device: {
          queue: {
            writeBuffer: (
              to: GPUBuffer,
              at: number,
              words: { byteLength: number },
              from = 0,
              n = 0,
            ) => {
              void from
              into.add(to)
              const bytes = n * 4 || words.byteLength
              for (let k = 0; k < bytes; k += CLUSTER_INFO_BYTES)
                written.push((at + k) / CLUSTER_INFO_BYTES)
            },
          },
        } as unknown as GPUDevice,
        buffer,
        infoShift,
        placement: { baseOfRoot: new Int32Array([0, 1]), packedCount: 3 },
        seats: {
          seated: (w: number) => w === 0 || held,
          get moved() {
            return moved.size > 0
          },
          takeMoved(visit: (w: number, was: number) => void) {
            for (const [w, was] of moved) visit(w, was)
            moved.clear()
          },
        },
        measure() {},
        wrote(first: number, count: number) {
          for (let k = 0; k < count; k++) told.push(first + k)
        },
      }),
    },
  )
  const move = (now: boolean, shift: number) => {
    if (!moved.has(1)) moved.set(1, infoShift[1])
    held = now
    infoShift[1] = shift
  }
  const flags = () => [0, 1, 2].map((p) => [clusters.residentFlag(p), clusters.refusedFlag(p)])
  /** A cut made anew takes the running one's place, the actor in none of its slots: nothing of it
   *  moved there. */
  const remade = () => {
    moved.clear()
    held = false
    infoShift = Uint32Array.from([0, UNSEATED])
    buffer = bufferOf()
  }
  /** The running cut's records lie in a wider buffer, that holds them (`../dag/slotGrowth.ts`). */
  const widened = () => (buffer = bufferOf())
  pages.forEach((_, p) => clusters.touchPage(p))
  return { residency, clusters, classes, written, told, into, move, remade, widened, flags }
}

test("an actor's pages read resident in its slot alone, its records where the slot lies", () => {
  const { residency, classes, written, move, flags } = seated()
  residency.sync()
  assert.deepEqual(
    flags(),
    [
      [1, 0],
      [0, 0],
      [0, 0],
    ],
    'in the pool, in no slot',
  )
  assert.deepEqual([...classes.counts], [[3, 1]])
  assert.equal(residency.owed, false)
  move(true, 0)
  assert.equal(residency.owed, true, 'a seat taken owes a pass')
  written.length = 0
  residency.sync()
  assert.deepEqual(
    flags(),
    [
      [1, 0],
      [1, 0],
      [0, 1],
    ],
    'seated: resident, and given up',
  )
  assert.ok(written.includes(1), 'its record at the slot’s')
  assert.deepEqual([...classes.counts], [[3, 2]])
  // It leaves: its records are let go before its slot is another's.
  move(false, 0)
  residency.sync()
  assert.deepEqual(flags(), [
    [1, 0],
    [0, 0],
    [0, 0],
  ])
  assert.deepEqual([...classes.counts], [[3, 1]])
  move(false, UNSEATED)
  residency.sync()
  // Another slot, one record further.
  move(true, 1)
  written.length = 0
  residency.sync()
  assert.deepEqual(flags(), [
    [1, 0],
    [1, 0],
    [0, 1],
  ])
  assert.ok(written.includes(2) && !written.includes(1), `${written}`)
  assert.deepEqual([...classes.counts], [[3, 2]])
})

test('an actor in no slot of a cut made anew reads resident, or given up, no more', () => {
  const { residency, clusters, classes, move, remade, flags } = seated()
  move(true, 0)
  residency.sync()
  assert.deepEqual(flags().flat(), [1, 0, 1, 0, 0, 1])
  remade()
  residency.sync()
  assert.deepEqual(flags().flat(), [1, 0, 0, 0, 0, 0], 'its cell waits: the coarser actor draws on')
  const { pages, count } = clusters.residencyChanges
  assert.deepEqual([...pages.subarray(0, count)].sort(), [1, 2], 'the cut hears both')
  assert.deepEqual([...classes.counts], [[3, 1]])
})

test('records made wider are written no more than before; the next go to the wider buffer', () => {
  const { residency, classes, written, told, into, move, widened, flags } = seated()
  residency.sync()
  written.length = 0
  told.length = 0
  into.clear()
  const buffer = widened()
  residency.sync()
  assert.equal(written.length, 0, 'nothing it holds is written again')
  assert.deepEqual([...classes.counts], [[3, 1]])
  move(true, 0)
  residency.sync()
  assert.deepEqual(flags().flat(), [1, 0, 1, 0, 0, 1])
  assert.ok(written.includes(1))
  assert.deepEqual([...into], [buffer])
  assert.deepEqual(
    told,
    written,
    'each record written is told: a wider buffer in the making has it',
  )
})
