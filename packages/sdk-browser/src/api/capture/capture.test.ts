// A capture waits for what the world will draw (`readySessionOf`, `world.awaitPages`): taken as the
// world opens or as its scene changes, it reads the session once that is open and holds the change,
// its pages resident — never refused because the session is not open yet, nor taken on the image
// before the change. A world that holds nothing is captured too: its background.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { MeasuredWorld } from '../../session/explorer.ts'
import { Scene } from '../../session/world/scene.ts'
import { awaitViewPages, registerWorld } from '../../session/world/session.ts'
import { runtimeOf, sessionStandIn, type Open } from '../../session/world/runtime.fixture.ts'
import { capture } from './index.ts'

/** A world wired as `createWorld` wires one (`world.ts`) on a runtime whose session stands in:
 *  what the capture did, in order, and its scene. `fails` makes every opening fail. */
function worldOf(fails = false, reference = false) {
  const { session } = sessionStandIn()
  const steps: string[] = []
  Object.assign(session, {
    growsInPlace: () => true,
    addPlacements: async () => void steps.push('joined'),
    awaitPages: async () => void steps.push('pages'),
    // Two pixels high, bottom row first, as the engine reads them back.
    captureView: async (width: number, height: number) => (
      steps.push(`captured ${width}×${height}`),
      Uint8Array.from({ length: width * height * 4 }, (_, i) => (i < width * 4 ? 1 : 2))
    ),
  })
  // The reference of a 2 × 2 canvas, bottom row first, as `referenceCapture` records it.
  if (reference)
    Object.assign(session, {
      reference: { samples: 16, last: { holdFrames: 1, holdSeconds: 0, width: 2, height: 2 } },
      capture: async () => (
        steps.push('reference'),
        Uint8Array.from({ length: 16 }, (_, i) => (i < 8 ? 1 : 2))
      ),
    })
  const open = (async () => {
    if (fails) throw new Error('refused')
    steps.push('opened')
    return session
  }) as unknown as Open
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), () => steps.push('failed'), open)
  const view = () => runtime.explorer as MeasuredWorld | null
  const world = { render: () => void runtime.render() }
  registerWorld(
    world,
    { session: view, last: () => null, awaitPages: () => awaitViewPages(runtime, view) },
    { particles: [] },
  )
  return { world, scene, steps, dispose: runtime.dispose }
}

test('a capture taken as a shape joins a fresh world waits for its session and the shape', async () => {
  const { world, scene, steps, dispose } = worldOf()
  scene.add(object.mesh(geometry.box()))
  const { data } = await capture.buffer(world, { width: 2, height: 2 })
  assert.deepEqual(steps, ['opened', 'pages', 'captured 2×2'])
  assert.deepEqual([data[0], data.at(-1)], [2, 1], 'the top row first')
  // A shape added, no frame drawn since: the capture reads it joined, never the image before it.
  scene.add(object.mesh(geometry.sphere()))
  await capture.surface(world, { width: 2, height: 2 }).catch(() => {}) // no 2D canvas in Node
  assert.deepEqual(steps.slice(3), ['joined', 'pages', 'captured 2×2'])
  dispose()
})

test('a world that holds nothing is captured: its session opens on its empty scene', async () => {
  const { world, steps, dispose } = worldOf()
  await capture.buffer(world, { width: 1, height: 2 })
  assert.deepEqual(steps, ['opened', 'pages', 'captured 1×2'])
  dispose()
})

test('a world whose session cannot open is refused by name once its opening failed', async () => {
  const { world, steps, dispose } = worldOf(true)
  await assert.rejects(capture.buffer(world, { width: 1, height: 1 }), /draws nothing yet/)
  assert.deepEqual(steps, ['failed'], 'tried, said, then refused')
  dispose()
})

test('in reference mode the capture returns the reference image, top row first, of the canvas’s size', async () => {
  const { world, steps, dispose } = worldOf(false, true)
  const { data } = await capture.buffer(world, { width: 2, height: 2 })
  assert.deepEqual(steps, ['opened', 'pages', 'reference'], 'no aside view is drawn')
  assert.deepEqual([data[0], data.at(-1)], [2, 1])
  // Another size, though of as many bytes: refused, never read with the wrong rows.
  for (const asked of [
    { width: 4, height: 4 },
    { width: 4, height: 1 },
    { width: 1, height: 4 },
  ])
    await assert.rejects(capture.buffer(world, asked), { code: 'CAPTURE_SIZE' })
  dispose()
})
