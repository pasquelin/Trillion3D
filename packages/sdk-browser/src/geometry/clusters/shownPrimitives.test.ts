// What the placements of a primitive show of its records (`shownPrimitives.ts`, read by
// `clusterResidency.ts`): a record serves every placement of its primitive, so its class counts
// among the classes the views draw while one placement is neither parked nor hidden, and its raster
// outputs' clocks among the casters' while one is not parked — a hidden one that casts while hidden
// counts there alone. Every resident record keeps its class for the shading whatever they show.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createClusterState } from './clusterState.ts'
import { createClusterResidency } from './clusterResidency.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { rootWritten } from '../selection/rootsRevision.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

const page = (url: string) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {} }) as unknown as PageRec

/** One primitive of two pages, placed twice: the packed ranks 0-1 and 2-3 name records 0-1. */
const PAGES = [page('a0'), page('a1')]
const PACKED = [...PAGES, ...PAGES]

/** A residency over the two placements, its pages in the pool; the class each write gives
 *  (`written.classKey`), every record's raster outputs on the world's clock. */
function twoPlacements() {
  const roots = [0, 1].map(() => ({ pages: PAGES, parked: false, hidden: false }))
  const tallies = {
    classes: createPresentClasses(),
    drawnClasses: createPresentClasses(),
    casterClocks: createPresentClasses(),
  }
  const clusters = createClusterState(PACKED, undefined, () => 0)
  const made = { classKey: 7, buffer: { size: PACKED.length * CLUSTER_INFO_BYTES } as GPUBuffer }
  const residency = createClusterResidency({
    ...{ clusters, packedPages: PACKED, roots },
    follower: { sync() {}, dirty: false },
    cacheReady: () => true,
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: made.buffer,
      infoShift: new Uint32Array([0, 2 ** 32 - 2]),
      placement: { baseOfRoot: new Int32Array([0, 2]), packedCount: PACKED.length },
      measure() {},
    }),
    write: () => ({
      words: new Uint32Array(CLUSTER_INFO_WORDS),
      classKey: made.classKey,
      clocks: WORLD_TIME,
    }),
    ...tallies,
    cardClasses: createPresentClasses(),
    displacedClasses: createPresentClasses(),
    onResidenceChange() {},
  })
  PACKED.forEach((_, i) => clusters.touchPage(i))
  residency.sync()
  /** Root `rank` takes `flags`, written through its home's journal (`rootWritten`); the records
   *  synced; what each tally counts then. */
  const write = (rank: number, flags: { parked?: boolean; hidden?: boolean }) => {
    Object.assign(roots[rank], flags)
    rootWritten(rank)
    residency.sync()
    return counted()
  }
  const counted = () => ({
    shaded: [...tallies.classes.counts],
    drawn: [...tallies.drawnClasses.counts],
    casting: [...tallies.casterClocks.counts],
  })
  return { write, counted, clusters, residency, made }
}

const BOTH = { shaded: [[7, 2]], drawn: [[7, 2]], casting: [[WORLD_TIME, 2]] }

test('a primitive placed twice counts while one placement shows it, its shadow alone while one casts hidden', () => {
  const { write, counted } = twoPlacements()
  assert.deepEqual(counted(), BOTH, 'both placements shown: both records drawn and casting')
  assert.deepEqual(write(0, { parked: true }), BOTH, 'one parked: the other shows them all')
  const none = { shaded: [[7, 2]], drawn: [], casting: [] }
  assert.deepEqual(write(1, { parked: true }), none, 'both parked: nothing drawn, nothing cast')
  const shadow = { shaded: [[7, 2]], drawn: [], casting: [[WORLD_TIME, 2]] }
  assert.deepEqual(
    write(1, { parked: false, hidden: true }),
    shadow,
    'hidden while it casts: its shadow alone',
  )
  assert.deepEqual(write(1, { hidden: false }), BOTH, 'shown again: back in every tally')
})

test('a record written again while no placement shows it counts as they show it, and a cut made again counts every root anew', () => {
  const { write, counted, clusters, residency, made } = twoPlacements()
  write(0, { parked: true })
  write(1, { parked: true })
  // Another class worn while both are parked: written, shaded, never drawn.
  made.classKey = 9
  clusters.infoEpoch++
  residency.sync()
  assert.deepEqual(counted(), { shaded: [[9, 2]], drawn: [], casting: [] })
  assert.deepEqual(write(1, { parked: false }), {
    shaded: [[9, 2]],
    drawn: [[9, 2]],
    casting: [[WORLD_TIME, 2]],
  })
  // A cut made again (another buffer): every root counted anew, every record written anew.
  made.buffer = { size: PACKED.length * CLUSTER_INFO_BYTES } as GPUBuffer
  residency.sync()
  assert.deepEqual(counted(), { shaded: [[9, 2]], drawn: [[9, 2]], casting: [[WORLD_TIME, 2]] })
  assert.deepEqual(write(1, { parked: true }), { shaded: [[9, 2]], drawn: [], casting: [] })
})
