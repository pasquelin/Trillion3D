// The clusters whose finer group came in, as the residency upload names them (`finerPages.ts`): what
// has the shadow pages drawn from the coarser level drawn again. A cluster is named once, by the arrival
// that completes its finer group, at every placement that reads it, and never by an arrival that
// changes nothing of what was drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagFixture } from '../selection/dag.fixture.ts'
import { packed } from './selection/selectionHelpers.fixture.ts'
import { packDagSelection } from './pack/pack.ts'
import { dagPageUrls } from './pack/pack.fixture.ts'
import { createDagResidencyUpload } from './residencyUpload.ts'
import { pageResidency } from './readiness.fixture.ts'
import { createFinerPages, FINER_PAGES, type FinerPages, type FinerShare } from './finerPages.ts'

/** The shares a take hands over, all of them told. */
function taking(finer: Pick<FinerPages, 'take'>) {
  const shares: FinerShare[] = []
  finer.take((share) => shares.push(share) > 0)
  return shares
}

/** The test DAG placed `copies` times, its residency upload, and the pages a take names after the
 *  pages of urls `urls` are resident: `placement:url`. */
function placed(copies = 1) {
  const { roots } = packed(dagFixture())
  const dag = packDagSelection(Array.from({ length: copies }, () => ({ ...roots[0] })))
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const names = dagPageUrls(dag)
  const take = () => {
    const taken: string[] = []
    for (const share of taking(upload.finer))
      share.visit((w) => {
        const { pageBase } = dag.cutLinks[w]
        for (const rank of share.ranks!) taken.push(`${w}:${names[pageBase + rank]}`)
      })
    return taken.sort()
  }
  const land = (...urls: string[]) => {
    upload(pageResidency(Uint32Array.from(names, (url) => (urls.includes(url) ? 1 : 0))))
    return take()
  }
  return { dag, upload, take, land }
}

test('a cluster is named by the arrival that completes its finer group, once', () => {
  const { land, take } = placed()
  const none = [] as string[]
  assert.deepEqual(land('root'), none, 'the first level: nothing coarser was drawn')
  assert.deepEqual(land('root', 'mid-left'), none, 'half a group draws nothing')
  assert.deepEqual(land('root', 'mid-left', 'mid-right'), ['0:root'])
  assert.deepEqual(take(), none, 'taken once')
  const mids = ['root', 'mid-left', 'mid-right']
  assert.deepEqual(land(...mids), none, 'nothing moved')
  assert.deepEqual(land(...mids, 'leaf0', 'leaf1'), ['0:mid-left'], 'its side alone')
  assert.deepEqual(land(...mids), none, 'a group that leaves names none')
})

test('a load that brings every level at once names none: no coarser level was drawn', () => {
  const { land } = placed()
  const every = ['root', 'mid-left', 'mid-right', 'leaf0', 'leaf1', 'leaf2', 'leaf3']
  assert.deepEqual(land(...every), [] as string[])
})

test('every placement of the cluster is named', () => {
  const { land } = placed(3)
  land('root')
  assert.deepEqual(land('root', 'mid-left', 'mid-right'), ['0:root', '1:root', '2:root'])
})

test('more clusters than the list holds name their share whole, never the others', () => {
  const { dag } = placed(3)
  const finer = createFinerPages(dag)
  for (let k = 0; k <= FINER_PAGES; k++) finer.note(k % 2)
  assert.equal(finer.waiting, true)
  const [share, ...others] = taking(finer)
  assert.deepEqual([share.ranks, share.placements, others.length], [null, 3, 0])
  assert.equal(finer.waiting, false)
  assert.deepEqual(taking(finer), [])
})

test('a cut made again loses nothing the one it replaces named', () => {
  const { dag } = placed()
  const older = createFinerPages(dag),
    cut = createFinerPages(dag)
  cut.adopt(older)
  assert.equal(cut.waiting, false, 'nothing named: nothing to take')
  older.note(0)
  cut.adopt(older)
  assert.deepEqual(
    taking(cut).map((share) => share.ranks),
    [null],
    'any cluster may be concerned',
  )
})

test('a cluster named again while it waits is told once', () => {
  const { dag } = placed(3)
  const finer = createFinerPages(dag)
  finer.note(1)
  finer.take(() => false)
  finer.note(1)
  assert.deepEqual(
    taking(finer).map((share) => share.ranks),
    [[1]],
  )
})

test('a share a take does not tell stays named, by its clusters or whole', () => {
  const { dag } = placed(3)
  const finer = createFinerPages(dag)
  finer.note(1)
  finer.take(() => false)
  assert.equal(finer.waiting, true)
  assert.deepEqual(
    taking(finer).map((share) => share.ranks),
    [[1]],
  )
  for (let k = 0; k <= FINER_PAGES; k++) finer.note(0)
  finer.take(() => false)
  assert.deepEqual(
    taking(finer).map((share) => share.ranks),
    [null],
  )
  assert.equal(finer.waiting, false)
})
