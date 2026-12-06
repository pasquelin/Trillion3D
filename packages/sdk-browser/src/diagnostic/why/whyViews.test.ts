// Why each image was drawn, on a prepared runtime (`drawnQuad`): a view the page added, recorded by
// its role and the index the world draws it at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../../frame/backend/state/persistentView.ts'
import { createWhyRecord } from './record.ts'
import { openWhy } from './window.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'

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

// Mutant: an image's number among its view's own left out of the record (its session's frame
// alone), red — a view drawn beside another skips a frame at each of its images, and its last
// change (`changedAt`, counted in its own images) names no image of the record.
test('each image carries its number among its view’s own, on the scale of its noise’s clock', async () => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  /** The side view drawn at `tick`'s place, moving, then the main view, still. */
  const tick = async (at: number) => {
    renderWebgpuView(rt, view, cameraAt(at * 0.01, 3), 1)
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt)
  }
  // Past the answers the first images wait on.
  await tick(0)
  const reader = openWhy(why)
  for (let at = 1; at < 7; at++) await tick(at)
  const side = reader.read()!.images.filter(({ role }) => role === 'pageView')
  const steps = (numbers: number[]) => numbers.slice(1).map((value, at) => value - numbers[at]!)
  assert.deepEqual(steps(side.map(({ viewImage }) => viewImage)), [1, 1, 1, 1, 1], 'its own')
  assert.ok(
    steps(side.map(({ frame }) => frame)).every((step) => step > 1),
    'the session’s',
  )
  assert.equal(side.at(-1)!.viewImage, view.hold!.hold.noise.changedAt, 'its last change')
  await removeWebgpuView(rt, view)
})
