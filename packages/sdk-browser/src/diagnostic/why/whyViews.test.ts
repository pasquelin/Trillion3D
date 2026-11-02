// Why each image was drawn, on a prepared runtime (`drawnQuad`): an image a measurement forces, its
// verdict the hold's rule, and a view the page added, recorded by its role and the index the world
// draws it at.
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

test('an image a measurement forces is recorded drawn for `forced`, whatever the hold would say', async () => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const reader = openWhy(why)
  Object.assign(rt, { feedbackAB: { force: true } })
  renderWebgpuPages(rt, camera())
  assert.deepEqual([rt.run.frameVerdict, rt.run.drawnBecause], ['drawn', 'forced'])
  assert.deepEqual(
    reader.read()!.images.map(({ verdict, because }) => [verdict, because]),
    [['drawn', 'forced']],
  )
})

test('an image a measurement forces takes the hold’s verdict: withheld while the images are', async () => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const reader = openWhy(why)
  // A partition's load blocks on slow streaming: the images are withheld (`followFirstImage`).
  Object.assign(rt.run, { streamingBlocks: true })
  Object.assign(rt, { feedbackAB: { force: true } })
  renderWebgpuPages(rt, camera())
  assert.deepEqual([rt.run.frameVerdict, rt.run.drawnBecause], ['withheld', 'forced'])
  assert.deepEqual(
    reader.read()!.images.map(({ verdict, because }) => [verdict, because]),
    [['withheld', 'forced']],
  )
})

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
  assert.deepEqual(
    images.filter(({ role }) => role === 'pageView').flatMap(({ causes }) => causes),
    ['cameraCut', 'viewMoved'],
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
