// The residency of the clusters the cut draws (`clusterResidency.ts`): once in its pool slot, an opaque
// page and a frosted blended one have their cluster record written — the shadow maps draw the frosted one
// as opaque (`PageRec.frosted`) —, a clear blended one draws from its slot alone. All three are flagged
// resident; the shadow casters count the opaque and the frosted ones, and let them go with their slot. A blended page the imprints
// draw (`PageRec.carded`) has its record too, and its class counted, and casts nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createClusterState, shadowCasterCount } from './clusterState.ts'
import { createClusterResidency } from './clusterResidency.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { CLUSTER_INFO_BYTES, CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

const page = (url: string, more: Partial<PageRec>) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {}, ...more }) as unknown as PageRec
const PAGES = [
  page('opaque', {}),
  page('frosted', { transparent: true, frosted: true }),
  page('clear', { transparent: true, frosted: false }),
  page('pane', { transparent: true, carded: true }),
]

test('a frosted blended page has its cluster record written and casts, a clear one draws from its slot alone', () => {
  // Every address in the pool's first slot, until the pages leave it.
  let slot = 0
  const classes = createPresentClasses()
  const imprintClasses = createPresentClasses()
  const casterClocks = createPresentClasses()
  const clusters = createClusterState(PAGES, undefined, () => slot)
  const written: string[] = []
  const residency = createClusterResidency({
    clusters,
    packedPages: PAGES,
    // One root places them, shown.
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
    write: (rec) => {
      written.push(rec.url)
      const classKey = rec.url === 'pane' ? 1 : 0
      // Every surface's raster outputs read the world's clock (`rasterClocksOf`).
      return { words: new Uint32Array(CLUSTER_INFO_WORDS), classKey, clocks: WORLD_TIME }
    },
    classes,
    drawnClasses: createPresentClasses(),
    imprintClasses,
    displacedClasses: createPresentClasses(),
    casterClocks,
    onResidenceChange() {},
  })
  const touchAll = () => PAGES.forEach((_, i) => clusters.touchPage(i))
  touchAll()
  assert.equal(residency.sync(), true)
  assert.deepEqual(written.sort(), ['frosted', 'opaque', 'pane'])
  assert.deepEqual([...classes.counts], [[0, 1]], 'the image shades the opaque page alone')
  assert.deepEqual(
    [...imprintClasses.counts].sort(),
    [
      [0, 1],
      [1, 1],
    ],
    'a capture shades the pane too, and neither the frosted page nor the clear one',
  )
  assert.deepEqual(
    PAGES.map((_, i) => clusters.residentFlag(i)),
    [1, 1, 1, 1],
  )
  assert.equal(clusters.candidateCount, 1, 'the cut draws the opaque page alone')
  assert.equal(shadowCasterCount(clusters), 2, 'the maps draw the frosted one too')
  assert.deepEqual(
    [...casterClocks.counts],
    [[WORLD_TIME, 2]],
    'the clocks their shadows move with: the opaque page’s and the frosted one’s, never the pane’s',
  )
  // Their slot given back: none resident, none casting.
  slot = -1
  touchAll()
  residency.sync()
  assert.deepEqual(
    PAGES.map((_, i) => clusters.residentFlag(i)),
    [0, 0, 0, 0],
  )
  assert.equal(shadowCasterCount(clusters), 0)
  assert.equal(classes.counts.size + imprintClasses.counts.size, 0, 'their classes let go')
  assert.equal(casterClocks.counts.size, 0, 'and the clocks of the casters that left the pool')
})

// Load at best: a page whose bytes never come is flagged so beside its residency, where the cut
// reads it (`PageResidency.refused`): a root among them holds its sibling roots back no longer.
test('a page given up for good is flagged as the journal names it, noted for the cut and told; taken back, unflagged', () => {
  const pages = [page('lost', {})]
  // Out of the pool until a test puts it in.
  let slot = -1
  const clusters = createClusterState(pages, undefined, () => slot)
  const refused = new Set<string>(),
    told: number[] = []
  const residency = createClusterResidency({
    ...{ clusters, packedPages: pages, roots: [{ pages }], cacheReady: () => true },
    follower: { sync() {}, dirty: false },
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: { size: CLUSTER_INFO_BYTES } as GPUBuffer,
      infoShift: new Uint32Array(1),
      placement: { baseOfRoot: new Int32Array([0]), packedCount: 1 },
      measure() {},
    }),
    write: () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 }),
    ...{ classes: createPresentClasses(), drawnClasses: createPresentClasses() },
    ...{ imprintClasses: createPresentClasses(), displacedClasses: createPresentClasses() },
    ...{ casterClocks: createPresentClasses(), onResidenceChange() {} },
    refused: (rec) => refused.has(rec.url),
    onRefused: (at) => void told.push(at),
  })
  const named = () => {
    clusters.touchPage(0)
    residency.sync()
    return [...clusters.residencyChanges.pages]
  }
  refused.add('lost')
  assert.deepEqual(named(), [0], 'noted for the cut')
  assert.deepEqual([clusters.refusedFlag(0), clusters.residency.refused?.(0)], [1, 1])
  assert.deepEqual(told, [0], 'told: the rays read it again')
  const listed = () =>
    [clusters.residentPages(), clusters.flaggedPages()].map(({ pages, count }) => [
      ...pages.subarray(0, count),
    ])
  assert.deepEqual(listed(), [[], [0]], 'not resident; a cut made anew reads it given up')
  assert.deepEqual(named(), [], 'named again unmoved: nothing noted')
  // Its bytes come after all: resident and given up, listed once.
  slot = 0
  assert.deepEqual(named(), [0])
  assert.deepEqual(listed(), [[0], [0]], 'resident; a cut made anew reads it once')
  refused.delete('lost')
  assert.deepEqual(named(), [0], 'taken back: noted')
  assert.deepEqual([clusters.refusedFlag(0), told], [0, [0, 0]])
})
