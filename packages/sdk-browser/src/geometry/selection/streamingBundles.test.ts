import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptPageArray, collectPendingUrls, indexPagesByUrl, pageRequestUrl } from './requests.ts'
import { collectClusterPages } from './collect.ts'
import { rootCoverage } from './selection.ts'
import { selectVisiblePages } from '../cut/cut.fixture.ts'
import { dagFixture, wideCamera } from './dag.fixture.ts'
import { withBundles } from './helpers.fixture.ts'
import { engineCamera } from '../../camera/camera.fixture.ts'
import { createHeldResidency } from '../cut/held.fixture.ts'
import { graphDraws } from './drawSource.ts'

/** The collection of the DAG fixture with no page held yet: every page is missing, and allowed so. */
const collectedOf = (fixture: ReturnType<typeof dagFixture>) =>
  collectClusterPages(
    fixture.source,
    graphDraws(fixture.source, fixture.associations),
    fixture.metadata,
    new Map(),
    { allowMissing: true },
  )

test('a streaming bundle is one request that makes every cluster it carries drawable', () => {
  const fixture = dagFixture()
  const bundled = withBundles(fixture)
  const { roots, allPages } = collectedOf(fixture)
  const byUrl = indexPagesByUrl(allPages)
  assert.deepEqual(
    [...byUrl.keys()].sort(),
    ['bundle-rest', 'bundle-roots'],
    'residency is a property of the bundle',
  )
  const pending = collectPendingUrls(allPages, [])
  assert.deepEqual(
    pending.sort(),
    ['bundle-rest', 'bundle-roots'],
    'seven clusters cost two requests',
  )
  acceptPageArray(byUrl.get('bundle-rest')!, bundled.rest)
  acceptPageArray(byUrl.get('bundle-roots')!, bundled.roots)
  for (const rec of allPages) {
    assert.ok(rec.array, `${rec.url} not resident after its bundle arrived`)
    assert.equal(rec.array!.length, rec.triangles * 3)
    assert.deepEqual(
      [...rec.array!],
      [...(fixture.indices.get(rec.url) as Uint32Array)],
      `${rec.url} reads the wrong slice of its bundle`,
    )
  }
  const selected = selectVisiblePages(roots, engineCamera(wideCamera()), {
    pixelError: 0,
    viewport: [1280, 720],
    held: createHeldResidency(),
  })
  assert.deepEqual(selected.shown.map((page) => page.url).sort(), [
    'leaf0',
    'leaf1',
    'leaf2',
    'leaf3',
  ])
  fixture.geometry.dispose()
})

test('only the root bundle resident still covers the surface once', () => {
  const fixture = dagFixture()
  const bundled = withBundles(fixture)
  const { roots, allPages } = collectedOf(fixture)
  assert.deepEqual(
    rootCoverage(roots).map((page) => pageRequestUrl(page)),
    ['bundle-roots'],
  )
  acceptPageArray(indexPagesByUrl(allPages).get('bundle-roots')!, bundled.roots)
  const selected = selectVisiblePages(roots, engineCamera(wideCamera()), {
    pixelError: 0,
    viewport: [1280, 720],
    held: createHeldResidency(),
  })
  assert.deepEqual(
    selected.shown.map((page) => page.url),
    ['root'],
    'the pinned root covers the frame on its own',
  )
  assert.deepEqual(
    selected.wanted.map((page) => page.url).sort(),
    ['leaf0', 'leaf1', 'leaf2', 'leaf3'],
    'the finer cut keeps driving the streamer',
  )
  assert.ok(
    collectPendingUrls(selected.wanted, []).includes('bundle-rest'),
    'the missing bundle is what gets requested',
  )
  fixture.geometry.dispose()
})
