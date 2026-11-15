// The watch for a world's first frame (`runtime.ts`, `watchDrawn`) reads whether the page told the
// world not to draw from its held switch (`WorldRuntimeInputs.drawing`), never from the session
// options of the moment: those are built anew at each read, a session's to open with, and the
// building forgets what the open session holds (`budget.ts`, `sessionPools`, `activeGpu`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Scene } from './scene.ts'
import { runtimeOf } from './runtime.fixture.ts'

/** The watch's delay (`../openWatch.ts`, `OPENING_REPORT_MS`). */
const WATCH_MS = 10_000

test('a world told not to draw says nothing past its watch, and builds no session options for it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {})
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  scene.add(object.mesh(geometry.box()))
  let built = 0
  const options = () => (built++, { manifestUrl: '' })
  // No session opens: the watch alone could read the options.
  const runtime = runtimeOf(
    scene,
    new Promise(() => {}),
    (error) => assert.fail(String(error)),
    undefined,
    undefined,
    undefined,
    { options, drawing: () => false },
  )
  const before = built
  t.mock.timers.tick(WATCH_MS)
  assert.equal(warned.mock.callCount(), 0, 'nothing said: its page told it not to draw')
  assert.equal(built, before, 'no session options built by the watch')
  runtime.dispose()
})
