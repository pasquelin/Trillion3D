import assert from 'node:assert/strict'
import { Scene } from './scene.ts'
import { runtimeOf, type Open } from './runtime.fixture.ts'

/** A runtime over an empty scene that opens on `open`, and `change(apply)`: what the scene changed
 *  is resolved, applied before the frame, and handed to the session. */
export function changingRuntime(open: Open) {
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  const change = async (apply: () => void) => {
    apply()
    await runtime.settled()
    runtime.beforeFrame()
    await runtime.settled()
  }
  return { scene, runtime, change }
}
