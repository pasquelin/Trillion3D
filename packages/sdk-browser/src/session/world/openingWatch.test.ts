// The watch for a world's first frame (`runtime.ts`, `watchDrawn`) while the world opens: it says the
// step its loading says (`world.loading`), and nothing while its session opens, which has its own
// watch, nor on a hidden page, which draws none (#1702).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { fakePage } from './fakePage.fixture.ts'
import { runtimeOf, type Open } from './runtime.fixture.ts'
import { Scene } from './scene.ts'
import { createWorld } from './world.ts'

/** The console's lines, warned or told, and the watch's looks, led by the test. */
function led(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const said: string[] = []
  for (const method of ['warn', 'info'] as const)
    t.mock.method(console, method, (line: string) => void said.push(`${method} ${line}`))
  return { said, look: () => t.mock.timers.tick(10_000) }
}

/** A scene that holds a mesh. */
function filled() {
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  scene.add(object.mesh(geometry.box()))
  return scene
}

test('a session that opens under its own watch hushes the watch of its world, till it opened or failed', async (t) => {
  const { said, look } = led(t)
  let opening = false,
    fail!: (error: Error) => void
  const open = (_canvas: unknown, options: MeasuredWorldOptions) => {
    opening = true
    options.onOpeningStep?.('preparation', 'Reading the cache')
    return new Promise((_, reject) => (fail = reject))
  }
  const runtime = runtimeOf(filled(), Promise.resolve(), () => {}, open as unknown as Open)
  runtime.ask()
  for (let turn = 0; turn < 200 && !opening; turn++) await turns(1)
  assert.ok(opening, 'its session opens')
  for (let looks = 0; looks < 20; looks++) look()
  assert.deepEqual(said, [])
  fail(new Error('refused'))
  await turns(5)
  look()
  look()
  assert.equal(said.length, 1)
  assert.match(said[0], /^warn .*no session has opened, its session failed to open$/)
  runtime.dispose()
})

test('a hidden page draws no image: nothing is said of its world, however long', async (t) => {
  const { show } = fakePage(t)
  show('hidden')
  const { said, look } = led(t)
  const runtime = runtimeOf(filled(), new Promise(() => {}), (error) => assert.fail(String(error)))
  runtime.ask()
  await turns(1)
  for (let looks = 0; looks < 30; looks++) look()
  assert.deepEqual(said, [])
  show('visible')
  look()
  assert.equal(said.length, 1, 'shown: said')
  runtime.dispose()
})

test('a world whose device is not granted says so in the words of its loading', async (t) => {
  const gpu = {
    wgslLanguageFeatures: { has: () => true },
    requestAdapter: () => new Promise(() => {}),
  }
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: gpu })
  t.after(() => Reflect.deleteProperty(navigator, 'gpu'))
  const { said, look } = led(t)
  const canvas = Object.assign(new EventTarget(), {
    ...{ nodeName: 'CANVAS', width: 64, height: 64, clientWidth: 64, clientHeight: 64 },
    ...{ style: {}, getContext: () => null },
    ownerDocument: Object.assign(new EventTarget(), { defaultView: null }),
  }) as unknown as HTMLCanvasElement
  const world = createWorld(canvas, { interactive: false, loadingIndicator: false })
  world.scene.add(object.mesh(geometry.box()))
  world.invalidate()
  await turns(1)
  look()
  world.dispose()
  assert.equal(said.length, 1, said.join())
  assert.match(said[0], /^info .*waits for: Asking for the graphics device$/)
})
