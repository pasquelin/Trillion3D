// The main view placed at a rectangle of its canvas (`placeMainView`, `world.viewport`): it presents
// there from its next image, a move breaking its hold once for its place (`viewPlaced`); at a new
// size the viewport its host writes moves too, which frame entry counts as one camera move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WHY_CAUSES } from '../../diagnostic/why/names.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { camera } from './testScenes.fixture.ts'
import { drawnQuad } from './drawnQuad.fixture.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { placeMainView } from './state/persistentView.ts'

test('the main view placed at a rectangle presents there from its next image, a move breaking its hold once', async (t) => {
  const { rt } = await drawnQuad()
  const breaks = t.mock.method(rt.run.gate, 'breakView')
  placeMainView(rt, { x: 1.4, y: 2.6, width: 10.2, height: 4 })
  assert.deepEqual(rt.views.main.rect, { x: 1, y: 3, width: 10, height: 4 }, 'whole canvas pixels')
  assert.equal(breaks.mock.callCount(), 1, 'its held image broken')
  assert.equal(
    WHY_CAUSES[breaks.mock.calls[0].arguments[0] as number],
    'viewPlaced',
    'for its place: a new size moves the camera through its viewport',
  )
  placeMainView(rt, { x: 1, y: 3, width: 10, height: 4 })
  assert.equal(breaks.mock.callCount(), 1, 'the same rectangle breaks nothing')
  placeMainView(rt, undefined)
  assert.equal(rt.views.main.rect, undefined, 'the whole canvas again')
  assert.equal(breaks.mock.callCount(), 2)
})

test('the main view placed elsewhere at its size names its place alone; at a new size, the camera’s viewport moved', async (t) => {
  const why = createWhyRecord()
  const { rt } = await drawnQuad({ why })
  const reader = openWhy(why)
  const moves = t.mock.method(rt.run.gate.hold, 'cameraMoved')
  /** The main view's next image: its causes, and the camera moves its hold counted for it. */
  const next = async () => {
    reader.read()
    moves.mock.resetCalls()
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt)
    const images = reader.read()!.images.filter(({ role }) => role === 'main')
    return [images.flatMap(({ causes }) => causes), moves.mock.callCount()] as const
  }
  placeMainView(rt, { x: 0, y: 0, width: 32, height: 32 })
  await next()
  // Elsewhere on the canvas, at the same size: the place moved, the camera did not.
  placeMainView(rt, { x: 4, y: 0, width: 32, height: 32 })
  assert.deepEqual(await next(), [['viewPlaced'], 0], 'its place alone, no camera move')
  // At a new size, which the host writes as the view's viewport: the camera's viewport moved.
  placeMainView(rt, { x: 4, y: 0, width: 16, height: 32 })
  rt.setup.viewport = [16, 32]
  const [resized, moved] = await next()
  assert.ok(resized.includes('viewMoved'), 'its viewport moved')
  assert.equal(moved, 1, 'one camera move: `view` names it before the work its move owes itself')
})
