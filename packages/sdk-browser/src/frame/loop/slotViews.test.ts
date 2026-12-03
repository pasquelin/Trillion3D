// The paced image's slot beside the views the loop draws too (`slot.ts`): the loop's tick tells the
// pace whether its images go at their slot — none under a view placed over the main canvas — and
// whether the main view's is the only image it draws; an image owed there goes on the main canvas,
// judged in the main view's state, when another view's image begins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../backend/state/persistentView.ts'
import { families } from '../../session/host/families.ts'
import { holdsImage } from './slot.ts'
import { notingCanvas, slottedQuad } from './slot.fixture.ts'

// The effects' code, which a frame that draws them waits for (`familyUse.ts`), arrived.
await families.effects.load()

const RECT = { x: 4, y: 4, width: 16, height: 8 }

test('under a view placed over the main canvas the loop’s frame takes the canvas with its submit: no slot', async () => {
  const { rt, tick, takes } = await slottedQuad(4)
  const { view } = await addWebgpuView(rt, { rect: RECT })
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 1, 'put on the canvas as it is sent')
  await removeWebgpuView(rt, view)
})

test('beside a view drawn on a canvas of its own, a frame drawn before the last image’s slot holds no submit', async () => {
  const { rt, tick } = await slottedQuad(2)
  const own = notingCanvas({ rt })
  const { view } = await addWebgpuView(rt, { canvas: own.canvas })
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(!holdsImage(rt), 'its image would go to the device ahead of the held work')
  await removeWebgpuView(rt, view)
})

test('an image owed at its slot goes on the main canvas when another view’s image begins, in the main view’s state', async () => {
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  // Owed at refresh 2: refresh 1 draws no main frame.
  tick(1, false)
  assert.ok(Number.isFinite(rt.run.owed?.due), 'owed at refresh 2')
  const own = notingCanvas({ rt })
  const { view } = await addWebgpuView(rt, { canvas: own.canvas })
  takes.length = 0
  renderWebgpuView(rt, view, camera(), 0)
  assert.equal(takes.length, 1, 'the owed image on the main canvas')
  assert.ok(!Number.isFinite(rt.run.owed?.due), 'owed no more')
  await removeWebgpuView(rt, view)
})
