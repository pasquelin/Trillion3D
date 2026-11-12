import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { createWorld, type World } from './world.ts'

/** Each frame lives 10 ms, whatever the wall clock. */
export const STEP_MS = 10

/** A world that draws: `createWorld` on a mock device, its page leading it, disposed after `t`. */
export function drawingWorld(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const options = { interactive: false, device: gpu.device, fixedTimeStep: STEP_MS }
  const world = createWorld(canvasOf(gpu.device), options)
  t.after(() => world.dispose())
  return world
}

/** One frame asked of `world`, waited for until its hooks heard it: a world that draws may draw it
 *  once its session can. */
export async function framed(world: World, log: unknown[]) {
  const heard = log.length
  world.render()
  for (let turn = 0; log.length === heard && turn < 500; turn++) await new Promise(setImmediate)
  assert.ok(log.length > heard, 'the frame was lived')
}
