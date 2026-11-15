// The tests' light device (`fakeDeviceCore.ts`) loads no SDK module at import: what a test of the
// page workers' cut proves on the main thread (`workerCut.fixture.ts`) holds only while nothing the
// light device reads pulls the whole device (`fakeDevice.ts`), which loads it first — a module's
// door the device's own files read, re-exporting a fixture that runs on the whole device, did.
import test from 'node:test'
import assert from 'node:assert/strict'
import './fakeDeviceCore.ts'
import { loadedSdkWasm } from '../../../packages/sdk-browser/src/wasm/sdkWasm.ts'

test('the light device loads no SDK module at import', () => {
  assert.throws(() => loadedSdkWasm(), /SDK_WASM_UNAVAILABLE/)
})
