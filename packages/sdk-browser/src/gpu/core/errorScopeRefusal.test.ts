import test from 'node:test'
import assert from 'node:assert/strict'
import { madeChecked, validatedOrWhy, validationScope } from './errorScope.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test('a resource refused by its out-of-memory scope keeps its own error type, only a pipeline is mapped to GPUPipelineError', async () => {
  const gpu = fakeDevice()
  const refusing = validationScope(
    gpu.device,
    async () => {
      gpu.raise('[Device] out of memory', new GPUOutOfMemoryError('[Device] out of memory'))
      throw new Error('the build failed')
    },
    'out-of-memory',
  )
  await assert.rejects(refusing, (error: unknown) => {
    assert.ok(error instanceof GPUOutOfMemoryError)
    assert.ok(!(error instanceof GPUPipelineError))
    assert.equal(error.message, '[Device] out of memory')
    return true
  })
  assert.deepEqual(
    await validatedOrWhy(
      gpu.device,
      async () => {
        gpu.raise('[Device] out of memory', new GPUOutOfMemoryError('[Device] out of memory'))
        throw new Error('the build failed')
      },
      'out-of-memory',
    ),
    { refused: '[Device] out of memory' },
    'still a refusal for the caller that asks why',
  )
  assert.equal(gpu.scopes.length, 0)
})

test('a scope refusal is for good only where the validation scope caught it', async () => {
  const gpu = fakeDevice()
  const reasonOf = async (error: object) => {
    try {
      await madeChecked(
        gpu.device,
        () => gpu.raise('[Scope] refused', error),
        async () => 'used',
      )
    } catch (error) {
      return (error as GPUPipelineError).reason
    }
  }
  assert.equal(await reasonOf({ message: 'a validation error' }), 'validation')
  assert.equal(
    await reasonOf(new GPUOutOfMemoryError('out of memory')),
    'internal',
    'tried again with the backoff',
  )
  assert.equal(
    await reasonOf(new GPUInternalError('implementation failure')),
    'internal',
    'a pipeline the implementation fails to make is tried again too',
  )
  assert.equal(gpu.scopes.length, 0)
})

test('a pop the device rejects hides no error another scope captured, and is thrown when none did', async () => {
  const gpu = fakeDevice()
  const pop = gpu.device.popErrorScope.bind(gpu.device)
  let failFirst = true
  gpu.device.popErrorScope = () => {
    const popped = pop()
    if (!failFirst) return popped
    failFirst = false
    return popped.then(() => Promise.reject(new DOMException('NO', 'OperationError')))
  }
  await assert.rejects(
    madeChecked(
      gpu.device,
      () => gpu.raise('[Memory] refused', new GPUOutOfMemoryError('out of memory')),
      async () => 'used',
    ),
    (error: Error) => {
      assert.ok(error instanceof GPUPipelineError)
      assert.equal(error.message, 'out of memory', 'the captured error, not the rejected pop')
      assert.equal(error.reason, 'internal')
      return true
    },
  )
  failFirst = true
  await assert.rejects(
    madeChecked(
      gpu.device,
      () => 'made',
      async () => 'used',
    ),
    (error: unknown) => error instanceof DOMException,
  )
  assert.equal(gpu.scopes.length, 0, 'all three scopes were popped')
})

test('an error the internal scope caught is a refusal for the caller that asks why, as the out-of-memory one is', async () => {
  const gpu = fakeDevice()
  assert.deepEqual(
    await validatedOrWhy(
      gpu.device,
      async () => {
        gpu.raise('[Device] implementation failure', new GPUInternalError('implementation failure'))
        throw new Error('the build failed')
      },
      'internal',
    ),
    { refused: 'implementation failure' },
  )
  assert.equal(gpu.scopes.length, 0)
})

test('a host without the error classes classifies a refusal without throwing', async (t) => {
  const gpu = fakeDevice()
  for (const name of ['GPUValidationError', 'GPUOutOfMemoryError', 'GPUInternalError'] as const) {
    const real = (globalThis as Record<string, unknown>)[name]
    t.after(() => Object.assign(globalThis, { [name]: real }))
    delete (globalThis as Record<string, unknown>)[name]
  }
  await assert.rejects(
    validatedOrWhy(gpu.device, async () => {
      throw new Error('the build failed')
    }),
    /the build failed/,
  )
  assert.equal(gpu.scopes.length, 0)
})
