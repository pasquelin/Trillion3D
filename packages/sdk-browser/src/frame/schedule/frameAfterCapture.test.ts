// A world its page leads, asked a frame, a wait for pages or a read of its image while a capture
// draws aside — a reflection capture, a captured-scene sky light, a page's own capture, all one slot
// (`captureAside`) —, is never refused: the frame steps nothing and is drawn once the capture lets
// the engine go (`frameWaits`, `Engine.captureDrawing`), the wait and the read end on the image
// drawn after it. On the engine's own session over the mock device (`engineWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'

/** A world its page leads, of a box, its session open and drawn once; `drawing` a capture drawing
 *  aside, begun now, `ended` once it is over. */
async function capturingWorld(t: TestContext) {
  const { scene, runtime, said } = engineWorld(t)
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  assert.ok(await runtime.drawable(), `a session draws: ${said.failed}`)
  runtime.render()
  const session = runtime.explorer!
  const capture = { ended: false }
  const drawing = session.captureView(8, 8).then(() => void (capture.ended = true))
  return { runtime, session, capture, drawing }
}

test('a frame its page asks while a capture draws aside throws nothing, steps nothing, and is drawn with its step once the capture lets the engine go', async (t) => {
  const { runtime, capture, drawing } = await capturingWorld(t)
  let stepped = 0
  assert.doesNotThrow(() => runtime.render(() => void stepped++), 'never refused')
  assert.equal(stepped, 0, 'nothing stepped while it draws')
  await drawing
  await Promise.resolve()
  assert.ok(capture.ended)
  assert.equal(stepped, 1, 'drawn once the capture let go, with the step it asked')
})

test('a wait for pages asked while a capture draws aside waits for it and ends on the image drawn after it', async (t) => {
  const { session, capture, drawing } = await capturingWorld(t)
  await session.awaitPages()
  assert.ok(capture.ended, 'the capture over before the wait ends')
  await drawing
})

test('a read of the image asked while a capture draws aside waits for it and reads the image drawn after it', async (t) => {
  const { session, capture, drawing } = await capturingWorld(t)
  const pixels = await session.capture()
  assert.ok(capture.ended, 'the capture over before the image is read')
  assert.ok(pixels.length > 0)
  await drawing
})

test('a flush asked while a capture draws aside ends after it', async (t) => {
  const { session, capture, drawing } = await capturingWorld(t)
  await session.flush()
  assert.ok(capture.ended)
  await drawing
})
