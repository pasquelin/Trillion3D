// The residency of the clusters the cut draws (`clusterResidency.ts`): once in its pool slot, an opaque
// page and a frosted blended one have their cluster record written — the shadow maps draw the frosted one
// as opaque (`PageRec.frosted`) —, a clear blended one draws from its slot alone. All three are flagged
// resident; the shadow casters count the opaque and the frosted ones, and let them go with their slot.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createClusterState, shadowCasterCount } from './clusterState.ts'
import { createClusterResidency } from './clusterResidency.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'

const page = (url: string, more: Partial<PageRec>) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {}, ...more }) as unknown as PageRec
const PAGES = [
  page('opaque', {}),
  page('frosted', { transparent: true, frosted: true }),
  page('clear', { transparent: true, frosted: false }),
]

test('a frosted blended page has its cluster record written and casts, a clear one draws from its slot alone', () => {
  // Every address in the pool's first slot, until the pages leave it.
  let slot = 0
  const clusters = createClusterState(PAGES, undefined, () => slot)
  const written: string[] = []
  const residency = createClusterResidency({
    clusters,
    packedPages: PAGES,
    follower: { sync() {}, dirty: false },
    cacheReady: () => true,
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: { size: PAGES.length * CLUSTER_INFO_BYTES } as GPUBuffer,
      infoShift: new Uint32Array(1),
      placement: { baseOfRoot: new Int32Array([0]), packedCount: PAGES.length },
      measure() {},
    }),
    write: (rec) => {
      written.push(rec.url)
      return { words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0 }
    },
    classes: createPresentClasses(),
    displacedClasses: createPresentClasses(),
    onResidenceChange() {},
  })
  const touchAll = () => PAGES.forEach((_, i) => clusters.touchPage(i))
  touchAll()
  assert.equal(residency.sync(), true)
  assert.deepEqual(written.sort(), ['frosted', 'opaque'])
  assert.deepEqual(
    PAGES.map((_, i) => clusters.residentFlag(i)),
    [1, 1, 1],
  )
  assert.equal(clusters.candidateCount, 1, 'the cut draws the opaque page alone')
  assert.equal(shadowCasterCount(clusters), 2, 'the maps draw the frosted one too')
  // Their slot given back: none resident, none casting.
  slot = -1
  touchAll()
  residency.sync()
  assert.deepEqual(
    PAGES.map((_, i) => clusters.residentFlag(i)),
    [0, 0, 0],
  )
  assert.equal(shadowCasterCount(clusters), 0)
})
