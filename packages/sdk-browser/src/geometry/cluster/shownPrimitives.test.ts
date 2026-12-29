// What the placements of a primitive show of its records (`shownPrimitives.ts`, read by
// `clusterResidency.ts`): a record serves every placement of its primitive, so its class counts
// among the classes the views draw while one placement is neither parked nor hidden, and its raster
// outputs' clocks among the casters' while one is not parked and casts into the maps — a hidden one
// that casts while hidden counts there alone, one that casts no shadow among the views' alone. Every
// resident record keeps its class for the shading whatever they show.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createShownPrimitives } from './shownPrimitives.ts'
import { createClusterState } from './clusterState.ts'
import { residencyOf } from './clusterResidency.fixture.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { ANY_RANK, rootWritten } from '../selection/rootsRevision.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import { SHADOWLESS_ROOT, SHADOW_MAPLESS_ROOT } from '../../visibility/shader/castingMark.ts'

const page = (url: string) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {} }) as unknown as PageRec

/** One primitive of two pages, placed twice: the packed ranks 0-1 and 2-3 name records 0-1. */
const PAGES = [page('a0'), page('a1')]
const PACKED = [...PAGES, ...PAGES]

/** What a test writes on a root: its flags, and its mark (`ClusterRoot.mark`). */
type Flags = { parked?: boolean; hidden?: boolean; mark?: number }

/** A residency over the two placements, its pages in the pool; the class each write gives
 *  (`written.classKey`), every record's raster outputs on the world's clock; the packing's tables
 *  in `placed`, which a placement added at run time grows in place (`grow`). */
function twoPlacements() {
  const roots = [0, 1].map(() => ({ pages: PAGES, parked: false, hidden: false }))
  const placed = {
    infoShift: new Uint32Array([0, 2 ** 32 - 2]),
    baseOfRoot: new Int32Array([0, 2]),
  }
  const tallies = {
    classes: createPresentClasses(),
    drawnClasses: createPresentClasses(),
    casterClocks: createPresentClasses(),
  }
  const clusters = createClusterState(PACKED, undefined, () => 0)
  const made = { classKey: 7, buffer: { size: PACKED.length * CLUSTER_INFO_BYTES } as GPUBuffer }
  const records = () => ({
    words: new Uint32Array(CLUSTER_INFO_WORDS),
    classKey: made.classKey,
    clocks: WORLD_TIME,
  })
  const residency = residencyOf(PACKED, clusters, records, {
    roots,
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: made.buffer,
      infoShift: placed.infoShift,
      placement: { baseOfRoot: placed.baseOfRoot, packedCount: PACKED.length },
      measure() {},
    }),
    ...tallies,
  })
  PACKED.forEach((_, i) => clusters.touchPage(i))
  residency.sync()
  /** Root `rank` takes `flags`, journaled at `named` (`rootWritten`): what the tallies count. */
  const write = (rank: number, flags: Flags, named = rank) => {
    Object.assign(roots[rank], flags)
    rootWritten(named)
    residency.sync()
    return counted()
  }
  /** A third placement joins, shown, its tables grown in place: a member added at run time. */
  const grow = () => {
    roots.push({ pages: PAGES, parked: false, hidden: false })
    placed.infoShift = new Uint32Array([0, 2 ** 32 - 2, 2 ** 32 - 4])
    placed.baseOfRoot = new Int32Array([0, 2, 4])
    residency.sync()
    return counted()
  }
  const counted = () => ({
    shaded: [...tallies.classes.counts],
    drawn: [...tallies.drawnClasses.counts],
    casting: [...tallies.casterClocks.counts],
  })
  return { write, grow, counted, clusters, residency, made }
}

const BOTH = { shaded: [[7, 2]], drawn: [[7, 2]], casting: [[WORLD_TIME, 2]] }
const NONE = { shaded: [[7, 2]], drawn: [], casting: [] }
const SHADOW = { shaded: [[7, 2]], drawn: [], casting: [[WORLD_TIME, 2]] }

test('a primitive placed twice counts while one placement shows it, its shadow alone while one casts hidden', () => {
  const { write, counted } = twoPlacements()
  assert.deepEqual(counted(), BOTH, 'both placements shown: both records drawn and casting')
  assert.deepEqual(write(0, { parked: true }), BOTH, 'one parked: the other shows them all')
  assert.deepEqual(write(1, { parked: true }), NONE, 'both parked: nothing drawn, nothing cast')
  assert.deepEqual(
    write(1, { parked: false, hidden: true }),
    SHADOW,
    'hidden while it casts: its shadow alone',
  )
  assert.deepEqual(write(1, { hidden: false }), BOTH, 'shown again: back in every tally')
})

test('a placement whose mark casts nothing into the maps shows its records to the views alone: its clocks leave the casters’', () => {
  for (const mark of [SHADOWLESS_ROOT, SHADOW_MAPLESS_ROOT]) {
    const { write } = twoPlacements()
    write(0, { parked: true })
    const viewsAlone = { shaded: [[7, 2]], drawn: [[7, 2]], casting: [] }
    assert.deepEqual(write(1, { mark }), viewsAlone, `mark ${mark}: drawn, casting none`)
    assert.deepEqual(write(1, { mark: undefined }), BOTH, `mark ${mark} taken away: casting again`)
  }
})

test('a placement that joins thousands is read alone, and crosses its primitive as one written does', () => {
  const root = (parked: boolean) => ({ pages: PAGES, parked, hidden: false })
  const roots = Array.from({ length: 5000 }, () => root(true)),
    shown = createShownPrimitives(),
    crossed: number[] = []
  let read = 0
  const baseOf = (rank: number) => (read++, rank < 5000 ? 0 : 2)
  const follow = () => shown.follow(roots, baseOf, false, (base) => crossed.push(base))
  follow()
  read = 0
  roots.push(root(true), root(false))
  assert.equal(follow(), false, 'no root read again but those')
  assert.deepEqual([read, crossed, shown.shows(0), shown.shows(2)], [2, [2], 0, 3])
  roots.length = 1
  assert.equal(follow(), true, 'fewer roots: every one counted anew')
})

test('a placement added at run time, and a write that names no root, count every root anew and every record again', () => {
  const { write, grow } = twoPlacements()
  write(0, { parked: true })
  assert.deepEqual(write(1, { parked: true }), NONE, 'both parked: nothing drawn, nothing cast')
  // The roots grew, the cut was not made again: the third placement shows the records.
  assert.deepEqual(grow(), BOTH, 'the placement added shows them')
  // Its hide journaled as a write of no one root: every root read again, every record counted.
  assert.deepEqual(write(2, { hidden: true }, ANY_RANK), SHADOW, 'hidden while it casts')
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
