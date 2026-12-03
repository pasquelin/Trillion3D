// Why each image was drawn, on a prepared runtime (`drawnQuad`): a view the page added, recorded by
// its role and the index the world draws it at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../../frame/backend/state/persistentView.ts'
import { createWhyRecord } from './record.ts'
import { openWhy } from './window.ts'

test('a view the page added is recorded by its role and the index the world draws it at, counted apart', async () => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  const reader = openWhy(why)
  renderWebgpuView(rt, view, awayCamera(), 2)
  const window = reader.read()!
  assert.deepEqual(
    window.images.map(({ role, view: index }) => [role, index]),
    [['pageView', 2]],
  )
  assert.deepEqual(Object.keys(window.counts), ['pageView'], 'the main view’s counts untouched')
  await removeWebgpuView(rt, view)
})

test('a page view that alone moved names its move on its own image, never on the main view’s', async () => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  for (let i = 0; i < 30; i++) renderWebgpuPages(rt, camera())
  const reader = openWhy(why)
  renderWebgpuView(rt, view, awayCamera(), 1)
  for (let i = 0; i < 2; i++) renderWebgpuPages(rt, camera())
  const images = reader.read()!.images
  // Its targets made in the frame that draws it (`targetGrant.ts`, `askNow`): its own cause too.
  assert.deepEqual(
    images.filter(({ role }) => role === 'pageView').flatMap(({ causes }) => causes),
    ['cameraCut', 'viewMoved', 'targetsMade'],
  )
  assert.deepEqual(
    images.filter(({ role }) => role === 'main').flatMap(({ causes }) => causes),
    [],
    'the main camera never moved',
  )
  await removeWebgpuView(rt, view)
})

test('a window across a session the world reopened spans both, the record numbering its images on', async () => {
  const why = createWhyRecord()
  const first = (await drawnQuad({ why })).rt
  const reader = openWhy(why)
  renderWebgpuPages(first, camera())
  const second = (await drawnQuad({ why })).rt
  renderWebgpuPages(second, camera())
  const { images, frames } = reader.read()!
  assert.deepEqual(frames, { from: 0, to: images.length - 1 }, 'every image of both sessions')
  assert.ok(
    images.some((image, k) => k > 0 && image.frame < images[k - 1].frame),
    'the session reopened numbers its own images from 0 again',
  )
})
