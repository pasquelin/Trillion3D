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
import { createFinerPages, FINER_PAGES } from './finerPages.ts'

/** The test DAG placed `copies` times, its residency upload, and the pages a take names after the
 *  pages of urls `urls` are resident: `placement:url`. */
function placed(copies = 1) {
  const { roots } = packed(dagFixture())
  const dag = packDagSelection(Array.from({ length: copies }, () => ({ ...roots[0] })))
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const names = dagPageUrls(dag)
  const take = () => {
    const taken: string[] = []
    const apart = upload.finer.take(
      (w, rank) => void taken.push(`${w}:${names[dag.cutLinks[w].pageBase + rank]}`),
    )
    return { apart, taken: taken.sort() }
  }
  const land = (...urls: string[]) => {
    upload(pageResidency(Uint32Array.from(names, (url) => (urls.includes(url) ? 1 : 0))))
    return take()
  }
  return { dag, upload, take, land }
}

test('a cluster is named by the arrival that completes its finer group, once', () => {
  const { land, take } = placed()
  const none = { apart: true, taken: [] }
  assert.deepEqual(land('root'), none, 'the first level: nothing coarser was drawn')
  assert.deepEqual(land('root', 'mid-left'), none, 'half a group draws nothing')
  assert.deepEqual(land('root', 'mid-left', 'mid-right').taken, ['0:root'])
  assert.deepEqual(take(), none, 'taken once')
  const mids = ['root', 'mid-left', 'mid-right']
  assert.deepEqual(land(...mids), none, 'nothing moved')
  assert.deepEqual(land(...mids, 'leaf0', 'leaf1').taken, ['0:mid-left'], 'its side alone')
  assert.deepEqual(land(...mids), none, 'a group that leaves names none')
})

test('a load that brings every level at once names none: no coarser level was drawn', () => {
  const { land } = placed()
  const every = ['root', 'mid-left', 'mid-right', 'leaf0', 'leaf1', 'leaf2', 'leaf3']
  assert.deepEqual(land(...every), { apart: true, taken: [] })
})

test('every placement of the cluster is named', () => {
  const { land } = placed(3)
  land('root')
  assert.deepEqual(land('root', 'mid-left', 'mid-right').taken, ['0:root', '1:root', '2:root'])
})

test('past the most a take visits, it says so, and starts again from nothing', () => {
  const { dag } = placed(3)
  const finer = createFinerPages(dag)
  for (let k = 0; k <= FINER_PAGES; k++) finer.note(0)
  assert.equal(finer.waiting, true)
  let visits = 0
  assert.equal(
    finer.take(() => visits++),
    false,
    'more clusters than the list holds',
  )
  assert.equal(visits, 0)
  assert.equal(
    finer.take(() => visits++),
    true,
  )
  for (let k = 0; k < FINER_PAGES / 2; k++) finer.note(0)
  assert.equal(
    finer.take(() => visits++),
    false,
    'more placements than a take visits',
  )
  assert.equal(visits, FINER_PAGES)
  assert.equal(finer.waiting, false)
})

test('a cut made again loses nothing the one it replaces named', () => {
  const { dag } = placed()
  const older = createFinerPages(dag),
    cut = createFinerPages(dag)
  cut.adopt(older)
  assert.equal(cut.waiting, false, 'nothing named: nothing to take')
  older.note(0)
  cut.adopt(older)
  assert.equal(
    cut.take(() => {}),
    false,
    'any page may be concerned',
  )
})
