// A world its page leads, asked a frame, a wait for pages or a read of its image while a capture
// draws aside — a reflection capture, a captured-scene sky light, a page's own capture, all one slot
// (`captureAside`) —, is never refused: the frame steps nothing and is drawn once the capture lets
// the engine go (`frameWaits`, `Engine.captureDrawing`), the wait and the read end on the image
// drawn after it. On the engine's own session over the mock device (`engineWorld`).
import test, { type Mock, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { createDrawFrame } from './draw.ts'

type Session = NonNullable<ReturnType<typeof engineWorld>['runtime']['explorer']>

/** A world its page leads, of a box, its session open and drawn once; `drawing` a capture drawing
 *  aside, begun now — the page's `captureView` unless `begin` names another —, `ended` once it is
 *  over. */
async function capturingWorld(
  t: TestContext,
  begin: (session: Session) => Promise<unknown> = (session) => session.captureView(8, 8),
) {
  const { scene, runtime, said } = engineWorld(t)
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  assert.ok(await runtime.drawable(), `a session draws: ${said.failed}`)
  runtime.render()
  const session = runtime.explorer!
  const capture = { ended: false }
  const drawing = begin(session).then(() => void (capture.ended = true))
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

test('a frame its page asks while its surface capture draws is drawn with its step once the capture lets the engine go, nothing refused nor reported', async (t) => {
  const { runtime, capture, drawing } = await capturingWorld(t, (session) =>
    session
      .captureSurfaceView(
        { position: [0, 0, 5], target: [0, 0, 0], fov: 60, near: 0.1, far: 100 },
        { width: 8, height: 8 },
      )
      .then((surface) => surface.dispose()),
  )
  let stepped = 0
  assert.doesNotThrow(() => runtime.render(() => void stepped++), 'never refused')
  await drawing
  await Promise.resolve()
  assert.ok(capture.ended)
  assert.equal(stepped, 1, 'drawn once the capture let go, with the step it asked')
  const said = (console.error as unknown as Mock<typeof console.error>).mock.calls
  const failed = said.filter((call) => /A frame asked/.test(String(call.arguments[0])))
  assert.deepEqual(failed, [], 'the frame drawn, never reported failed')
})

test('a frame drawn while a capture is under way holds the views beside its main image with it, owed with it, never refused', () => {
  let drawing: Promise<void> | undefined = Promise.resolve()
  let views = 0
  const engine = {
    render() {},
    captureDrawing: () => drawing,
    refreshMs: () => null,
    pendingUrls: () => [],
    retainedRanks: () => [],
    cpuStep() {},
    cpuFrameEnd() {},
    overBudget: false,
  }
  const frame = createDrawFrame({
    camera: {} as never,
    streamer: { has: () => false, failed: () => false, retainRanks() {}, reserve() {} } as never,
    streaming: { queueCached() {}, ask() {} } as never,
    engine: engine as never,
    hostBytes: () => 0,
    drawViews: () => void views++,
  })
  assert.doesNotThrow(frame, 'never refused')
  assert.equal(views, 0, 'no view drawn into the capture’s')
  drawing = undefined
  frame()
  assert.equal(views, 1, 'drawn by the first frame after it')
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
