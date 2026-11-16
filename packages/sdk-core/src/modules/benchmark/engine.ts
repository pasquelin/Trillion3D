/**
 * The hardware benchmark's light door to the rest of the engine, in the core: the module's
 * descriptor, which the engine's table of modules lists (`../table.ts`), the levels a kept result
 * gives each quality group, which the world's quality reads under `'auto'`, the key of the adapter
 * a result was measured on, which the device's capabilities read, and the result's type. Its files
 * are in the base download already; the tests, their times and their arithmetic load behind the
 * benchmark family (`check:module-borders`).
 */
export { BENCHMARK_MODULE } from './descriptor.ts'
export { adapterKey, resultLevels, type HardwareBenchmarkResult } from './benchmarkResult.ts'
