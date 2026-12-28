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
import { compilingNow, track } from '../../lighting/deferred/compileLedger.ts'
import { worldOnItsWay } from './readiness.ts'
import type { WorldLoading } from './loading/state.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The watch's delay (`../openWatch.ts`, `OPENING_REPORT_MS`). */
const WATCH_MS = 10_000

/** The runtime of a scene whose session, `opened`, has opened. */
async function openedRuntime(scene: Scene, opened: unknown) {
  const runtime = runtimeOf(
    scene,
    Promise.resolve(),
    (error) => assert.fail(String(error)),
    (async () => opened) as unknown as Open,
  )
  runtime.ask()
  for (let turn = 0; turn < 200 && !runtime.explorer; turn++) await turns(1)
  return runtime
}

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
  const opened = Object.assign(session, { onItsWay: () => compilingNow(device) })
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  scene.add(object.mesh(geometry.box()))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {}),
    told = t.mock.method(console, 'info', () => {})
  const runtime = await openedRuntime(scene, opened)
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
    /waits for: programs compiling: water class$/,
  )
  land()
  await turns(1)
  t.mock.timers.tick(WATCH_MS)
  assert.equal(warned.mock.callCount(), 0, 'its frame may be a moment behind its last program')
  t.mock.timers.tick(WATCH_MS)
  assert.match(String(warned.mock.calls[0].arguments[0]), /its session is open and draws nothing$/)
  runtime.dispose()
})

/** What `worldOnItsWay` says of a world standing as `more` says, nothing on its way else. */
function saidOf({
  explorer = null,
  loading = {},
  flying,
  joining,
  resolving,
  opening,
}: {
  explorer?: unknown
  loading?: Partial<WorldLoading>
  flying?: Promise<unknown>
  joining?: Promise<unknown>
  resolving?: Promise<void>
  opening?: Promise<void>
}) {
  const parts = {
    resolves: { running: resolving ?? null },
    contents: { joining, joined: 3 },
    inputs: { flying: () => flying, loadingNow: () => loading },
    state: { explorer, closed: 'closed', prepared: 2 },
  }
  return worldOnItsWay(parts as unknown as Parameters<typeof worldOnItsWay>[0], {
    running: opening ?? null,
  })
}

test('a world says the step of its loading while it opens', () => {
  const under = Promise.resolve(),
    loading = { step: 'models', words: 'Loading the models', completed: 7 } as const
  assert.deepEqual(saidOf({ loading }), [], 'nothing under way: a step is no proof')
  for (const way of [{ opening: under }, { resolving: under }, { flying: under }])
    assert.deepEqual(saidOf({ loading, ...way }), [{ what: 'Loading the models', done: 7 }])
})

test('a world whose session is open says what joins it and what its session says, never the image itself', () => {
  const under = Promise.resolve(),
    pages = { what: 'pages loading', done: 1 },
    explorer = { onItsWay: () => [pages] },
    image = { step: 'image', words: 'Drawing the first image' } as const
  assert.deepEqual(saidOf({ explorer, loading: image }), [pages])
  assert.deepEqual(saidOf({ explorer, loading: image, resolving: under }), [
    { what: 'Preparing the meshes', done: 2 },
    pages,
  ])
  assert.deepEqual(saidOf({ explorer, loading: image, joining: under }), [
    { what: 'objects joining the session', done: 3 },
    pages,
  ])
  const network = { step: 'network', words: 'Waiting for the network' } as const
  assert.deepEqual(saidOf({ explorer, loading: network }), [
    { what: 'Waiting for the network', done: 0 },
    pages,
  ])
})

test('a world whose opening never ends is told, then warned of once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {}),
    told = t.mock.method(console, 'info', () => {})
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  scene.add(object.mesh(geometry.box()))
  const runtime = runtimeOf(scene, new Promise(() => {}), (error) => assert.fail(String(error)))
  runtime.ask()
  await turns(1)
  for (let look = 0; look < 60; look++) t.mock.timers.tick(WATCH_MS)
  assert.equal(told.mock.callCount(), 1)
  assert.equal(warned.mock.callCount(), 1)
  assert.match(String(warned.mock.calls[0].arguments[0]), /still waits, unchanged for 60 s/)
  runtime.dispose()
})

test('a world whose scene is filled past the first look is watched still', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {}),
    told = t.mock.method(console, 'info', () => {})
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  let drawing = false
  const runtime = runtimeOf(
    scene,
    new Promise(() => {}),
    (error) => assert.fail(String(error)),
    undefined,
    undefined,
    undefined,
    { drawing: () => drawing },
  )
  t.mock.timers.tick(WATCH_MS)
  scene.add(object.mesh(geometry.box()))
  t.mock.timers.tick(WATCH_MS)
  assert.equal(told.mock.callCount(), 0, 'told not to draw')
  drawing = true
  t.mock.timers.tick(WATCH_MS)
  t.mock.timers.tick(WATCH_MS)
  assert.equal(told.mock.callCount() + warned.mock.callCount(), 1, 'awaited now: said')
  runtime.dispose()
})

test('objects added while a join stands still do not hush its warning', async (t) => {
  const { session } = sessionStandIn()
  let joining = false
  const addPlacements = () => ((joining = true), new Promise(() => {}))
  const opened = Object.assign(session, { addPlacements })
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  // One geometry, prepared before the first look: what is added is prepared at once, however slow
  // the machine, and the join alone is on its way at each look.
  const box = geometry.box()
  const add = () => scene.add(object.mesh(box))
  add()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const warned = t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const runtime = await openedRuntime(scene, opened)
  // The geometry is prepared in real time, which no count of turns bounds.
  add()
  const late = performance.now() + 30_000
  while (!joining && performance.now() < late) await turns(1)
  assert.ok(joining, 'a mesh joins the open session')
  for (let look = 0; look < 12; look++) {
    if (look % 3 === 0) add()
    await turns(20)
    t.mock.timers.tick(WATCH_MS)
  }
  const lines = warned.mock.calls.map((call) => String(call.arguments[0]))
  assert.equal(lines.length, 1, lines.join())
  assert.match(lines[0], /unchanged for 60 s, for: objects joining the session$/)
  runtime.dispose()
})
