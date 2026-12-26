// A scene that writes a surface at every image from its opening on — the clock of a blended surface, a water's — shows its first
// image (#1822). The write ages the clusters' records (`ClusterState.infoEpoch`), which the image under way writes again before its
// cut (`syncRecords`): read at the image's entry, that pass was owed for ever, and no image was ever shown. A page the
// pool took since the cut, or records never written, still hold it.
// Mutant: `clustersOwed` read by `viewLoading` in place of `clustersMissing`, red: withheld at every image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { residencyOf } from '../../geometry/cluster/clusterResidency.fixture.ts'
import { createClusterState } from '../../geometry/cluster/clusterState.ts'
import { CLUSTER_INFO_WORDS } from '../../geometry/dag/info/clusterInfoLayout.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'

const page = (url: string) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {} }) as unknown as PageRec

/** A runtime at its opening, over the records of two pages, both in the pool. */
function openingRt() {
  const pages = [page('near'), page('far')]
  const rt = settledRt()
  const clusters = createClusterState(pages, undefined, () => 0)
  const buffer = { size: 1024 } as GPUBuffer
  const residency = residencyOf(
    pages,
    clusters,
    () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 }),
    {
      target: () => ({
        device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
        buffer,
        infoShift: new Uint32Array(1),
        placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
        measure() {},
      }),
    },
  )
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  Object.assign(rt, { clock: { narrow() {}, widen() {} } })
  Object.assign(rt.diag, { engineDiagnostic() {} })
  Object.assign(rt.services, {
    clustersOwed: () => residency.owed,
    clustersMissing: () => residency.missing,
  })
  /** One image: the scene's surface written, the first image followed, then the records' pass. */
  const image = () => {
    clusters.infoEpoch++
    followFirstImage(rt)
    residency.sync()
    return rt.run.imageWithheld
  }
  return { rt, clusters, residency, image }
}

test('a surface written at every image holds the first image no longer than its pages do', () => {
  const { clusters, residency, image } = openingRt()
  clusters.touchPage(0)
  assert.equal(image(), true, 'no record is written yet')
  assert.equal(residency.missing, false)
  clusters.touchPage(1)
  assert.equal(image(), true, 'a page came since the cut')
  assert.equal(image(), false, 'the pages in, the surface still written: shown')
})

test('the surfaces written leave the pass owed, which a settled view waits for', () => {
  const { clusters, residency } = openingRt()
  residency.sync()
  clusters.infoEpoch++
  assert.deepEqual([residency.owed, residency.missing], [true, false])
})
