// The clock advanced by hand and a minimal render descriptor, for the pipeline tests (fullscreen.test.ts and its siblings);
// `handTimers` also holds the page's timers for the page-leave test (session/world) and the audio tests.
import type { TestContext } from 'node:test'

/** Time advanced by hand, for the test's length: a refused compile's retry is a timer (`retryAfter`), its wait spread by `random` (the middle of the spread, no spread, unless the test gives its own). */
export const fakeClock = (t: TestContext, random = 0.5) => {
  t.mock.method(Math, 'random', () => random)
  return handTimers(t)
}

/** The page's timers held by hand for the test's length: `ms` milliseconds of them run by the
 *  tick it returns. */
export function handTimers(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return (ms: number) => t.mock.timers.tick(ms)
}

export const triangle = (label: string): GPURenderPipelineDescriptor => ({
  label,
  layout: 'auto',
  vertex: { module: {} as GPUShaderModule, entryPoint: 'vs' },
})

export const computeDescriptor = {
  layout: 'auto',
  compute: { module: {} as GPUShaderModule, entryPoint: 'main' },
} as const

/** The device's asynchronous compute compile, counted: refused with `error` while `refuse` holds, landing otherwise. */
export const refusingDevice = (
  device: GPUDevice,
  error: () => unknown = () => new GPUPipelineError('NO', { reason: 'internal' }),
) => {
  const compile = { refuse: true, asked: 0 }
  device.createComputePipelineAsync = (() => {
    compile.asked++
    return compile.refuse ? Promise.reject(error()) : Promise.resolve({})
  }) as unknown as typeof device.createComputePipelineAsync
  return compile
}
