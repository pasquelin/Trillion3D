// The watch for a world's first frame (`runtime.ts`, `watchDrawn`) reads whether the page told the
// world not to draw from its held switch (`WorldRuntimeInputs.drawing`), never from the session
// options of the moment: those are built anew at each read, a session's to open with, and the
// building forgets what the open session holds (`budget.ts`, `sessionPools`, `activeGpu`). A world
// whose session still compiles waits, by name, and is no fault (#1702).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Scene } from './scene.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'
import { compilingWords, track } from '../../lighting/deferred/compileLedger.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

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

test('a session whose programs compile is said to compile them, by name; one with nothing on its way is said to draw nothing', async (t) => {
  const device = {} as GPUDevice
  let land!: () => void
  track(device, new Promise<void>((resolve) => (land = resolve)), false, 'water class')
  const { session } = sessionStandIn()
  const opened = Object.assign(session, { onItsWay: () => compilingWords(device) })
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  scene.add(object.mesh(geometry.box()))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {}),
    told = t.mock.method(console, 'info', () => {})
  const runtime = runtimeOf(
    scene,
    Promise.resolve(),
    (error) => assert.fail(String(error)),
    (async () => opened) as unknown as Open,
  )
  runtime.ask()
  for (let turn = 0; turn < 200 && !runtime.explorer; turn++) await turns(1)
  assert.ok(runtime.explorer, 'its session is open')
  await runtime.settled()
  t.mock.timers.tick(WATCH_MS)
  assert.deepEqual(
    warned.mock.calls.map((call) => call.arguments[0]),
    [],
    'its programs compile: no fault',
  )
  assert.match(
    String(told.mock.calls[0].arguments[0]),
    /waits for programs compiling: water class$/,
  )
  land()
  await turns(1)
  t.mock.timers.tick(WATCH_MS)
  assert.match(String(warned.mock.calls[0].arguments[0]), /its session is open and draws nothing$/)
  runtime.dispose()
})
