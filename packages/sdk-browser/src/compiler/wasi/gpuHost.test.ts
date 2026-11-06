import test from 'node:test'
import assert from 'node:assert/strict'
import { gpuHost } from './gpuHost.ts'

/** What a poll answers once the device is lost. */
const LOST = 0xffff_ffff

/** A device that makes pipelines off the thread only: an entry point named `internal:…` or
 *  `validation:…` is refused with that reason, one named `sync:…` throws at the call, its name the
 *  message of both. */
function fakeDevice() {
  return {
    limits: { maxStorageBufferBindingSize: 1 << 20, maxBufferSize: 1 << 20 },
    lost: new Promise<never>(() => {}),
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: ({ compute }: { compute: { entryPoint: string } }) => {
      const [reason] = compute.entryPoint.split(':')
      if (reason === 'sync') throw new TypeError(compute.entryPoint)
      if (reason === 'internal' || reason === 'validation')
        return Promise.reject(Object.assign(new Error(compute.entryPoint), { reason }))
      return Promise.resolve({ entryPoint: compute.entryPoint })
    },
  }
}

/** The host's calls over a fake page GPU, a memory they read, and `entry` laid in it. */
async function opened(t: test.TestContext) {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() =>
    navigator
      ? Object.defineProperty(globalThis, 'navigator', navigator)
      : Reflect.deleteProperty(globalThis, 'navigator'),
  )
  const device = fakeDevice()
  const adapter = {
    limits: { ...device.limits, maxStorageBuffersPerShaderStage: 8 },
    requestDevice: async () => device,
  }
  const gpu = { requestAdapter: async () => adapter }
  Object.defineProperty(globalThis, 'navigator', { value: { gpu }, configurable: true })
  const memory = new ArrayBuffer(1 << 12)
  const calls = gpuHost(() => memory)
  const call = (name: string, args: number[] = []) => calls[name].call(args, 1)
  // The host reads the name within the call, so every name is laid at one place.
  const entry = (name: string) => {
    const bytes = new TextEncoder().encode(name)
    new Uint8Array(memory).set(bytes, 64)
    return [0, 0, 64, bytes.length]
  }
  const reason = () => {
    const length = Number(call('reason', [1024, 256]))
    return new TextDecoder().decode(new Uint8Array(memory, 1024, length))
  }
  assert.equal(await call('open', [8, 0]), 0)
  return { call, entry, reason }
}

test('a pipeline is made off the thread: kept when it lands, its refusal filed in the scopes the thread held', async (t) => {
  const { call, entry, reason } = await opened(t)
  call('push_scopes')
  assert.ok((await call('pipeline', entry('main'))) > 0, 'made by the asynchronous call alone')
  assert.equal(await call('pop_scopes'), 0)

  call('push_scopes')
  assert.equal(await call('pipeline', entry('internal:out of slots')), 0)
  assert.equal(await call('pipeline', entry('validation:no entry point')), 0)
  assert.equal(await call('pop_scopes'), 1, 'the refusal reaches the pop')
  assert.equal(reason(), 'Error: validation:no entry point', 'validation before internal')

  call('push_scopes')
  assert.equal(await call('pipeline', entry('sync:no descriptor')), 0)
  assert.equal(await call('pop_scopes'), 1, 'a throw at the call is filed as a refusal')
  assert.equal(reason(), 'TypeError: sync:no descriptor', 'in the same words')

  assert.ok((await call('pipeline', entry('main'))) > 0, 'made outside any scope')
  assert.equal(await call('poll', [512, 4]), 0, 'the device kept')
  assert.equal(await call('pipeline', entry('validation:outside')), 0)
  assert.equal(await call('poll', [512, 4]), LOST, 'a refusal no scope catches loses the device')
  assert.match(reason(), /no scope caught: Error: validation:outside/)
})
