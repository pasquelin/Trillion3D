// A page whose source let it go for good (`PageRec.left`) is resident no more and its cluster
// record let go, though its slot stays — another source of its primitive reads the same address
// (`clusterResidency.ts`): the classes it wore leave the image's and the imprints' counts, which the
// classes of the graphs are let go by (`../../frame/loop/framePipelines.ts`). Where only a slot
// given back let a record go: a mesh given another material kept its old record, and its class,
// for the session's life.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createClusterState, shadowCasterCount } from './clusterState.ts'
import { createClusterResidency } from './clusterResidency.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'

const page = (url: string) =>
  ({ url, geometryPage: { url: 'shared' }, attributes: {}, material: {} }) as unknown as PageRec
/** The same address worn by two sources, each its own record and class. */
const PAGES = [page('kept'), page('gone')]
const CLASS = new Map([
  ['kept', 3],
  ['gone', 5],
])

test('a page let go for good leaves the counts and its record, its slot kept', () => {
  const classes = createPresentClasses(),
    imprintClasses = createPresentClasses()
  const clusters = createClusterState(PAGES, undefined, () => 0)
  const residency = createClusterResidency({
    clusters,
    packedPages: PAGES,
    roots: [{ pages: PAGES }],
    follower: { sync() {}, dirty: false },
    cacheReady: () => true,
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: { size: PAGES.length * CLUSTER_INFO_BYTES } as GPUBuffer,
      infoShift: new Uint32Array(1),
      placement: { baseOfRoot: new Int32Array([0]), packedCount: PAGES.length },
      measure() {},
    }),
    write: (rec) => ({
      words: new Uint32Array(CLUSTER_INFO_WORDS),
      classKey: CLASS.get(rec.url)!,
      clocks: 0,
    }),
    classes,
    drawnClasses: createPresentClasses(),
    imprintClasses,
    displacedClasses: createPresentClasses(),
    casterClocks: createPresentClasses(),
    onResidenceChange() {},
  })
  PAGES.forEach((_, i) => clusters.touchPage(i))
  residency.sync()
  assert.deepEqual([...classes.counts.keys()].sort(), [3, 5])
  assert.deepEqual([...imprintClasses.counts.keys()].sort(), [3, 5])
  // Let go for good, named by its source; the slot still holds the address.
  PAGES[1].left = true
  clusters.touchPage(1)
  assert.equal(residency.sync(), true)
  assert.deepEqual([...classes.counts.keys()], [3], 'the image shades the kept one alone')
  assert.deepEqual([...imprintClasses.counts.keys()], [3], 'and so does a capture')
  assert.deepEqual([clusters.residentFlag(0), clusters.residentFlag(1)], [1, 0])
  assert.equal(clusters.candidateCount, 1)
  assert.equal(shadowCasterCount(clusters), 1)
  assert.equal(clusters.offsetOf(1), 0, 'its slot kept')
  // Named again as the slot moves, it stays out.
  clusters.touchPage(1)
  residency.sync()
  assert.deepEqual([...classes.counts], [[3, 1]])
})
