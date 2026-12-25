import './sessionCode.fixture.ts'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { headless } from '../../api/headlessFamily.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { createWorld, type World } from './world.ts'
import type { WorldOptions } from './options.ts'
import { eventually } from '../../geometry/streaming/eventually.fixture.ts'

/** Each frame lives 10 ms, whatever the wall clock. */
export const STEP_MS = 10

/** The page a test's world is made in, for `t`: its console quiet, the GPU's globals installed and
 *  every fetch answered 404; the mock device the world draws on. */
export function quietPage(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  return fakeDevice(BACKEND)
}

/** What a test's world is made with beside its page and its device, which `pageWorld` sets. */
export type PageWorldOptions = Omit<WorldOptions, 'interactive' | 'device'>

/** A world `createWorld` makes on `gpu`'s device, its page leading it, with `options` besides: they
 *  can neither hand the world its controls nor another device. */
export const pageWorld = (gpu: ReturnType<typeof fakeDevice>, options: PageWorldOptions = {}) =>
  createWorld(canvasOf(gpu.device), { ...options, interactive: false, device: gpu.device })

/** A world `pageWorld` makes with `options` on the quiet page of `t` (`quietPage`), disposed after it. */
export function quietWorld(t: TestContext, options: PageWorldOptions = {}) {
  const world = pageWorld(quietPage(t), options)
  t.after(() => world.dispose())
  return world
}

/** A world that draws: `createWorld` on a mock device, its page leading it, disposed after `t`. */
export const drawingWorld = (t: TestContext) => quietWorld(t, { fixedTimeStep: STEP_MS })

/** How long a frame nothing draws is waited for before its test fails, saying so: a hang made a red,
 *  never a margin a slow machine's opening is held to. */
const HANG_MS = 120_000

/** One frame asked of `world`, waited for until its hooks heard it: a world that draws may draw it
 *  once its session can. What its opening waits on runs on other threads (a cut's digest), which no
 *  count of the event loop's turns bounds. `message` says what a frame never heard breaks. */
export async function framed(
  world: World,
  log: readonly unknown[],
  message = 'the frame was lived',
) {
  const heard = log.length
  world.render()
  const hung = performance.now() + HANG_MS
  await eventually(() => log.length > heard || performance.now() > hung)
  assert.ok(log.length > heard, message)
}

/** A world that ticks its frames and draws none, disposed after `t`. */
export async function tickingWorld(t: TestContext) {
  const world = (await headless()).createWorld(null, { fixedTimeStep: STEP_MS, interactive: false })
  t.after(() => world.dispose())
  return world
}
