// What the tests of the SDK module's loader (`sdkWasm.test.ts`, `sdkWasmRefusals.test.ts`) read:
// the bytes the repository ships, and a fresh instance of the loader for each scenario.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const MODULE = readFileSync(join(import.meta.dirname, 'kernels.wasm'))

type WasmModule = typeof import('./sdkWasm.ts')
let counter = 0
/** A fresh loader instance: its remembered `pending` has not decided anything yet. */
export function fresh(): Promise<WasmModule> {
  return import(`./sdkWasm.ts?fresh=${counter++}`) as Promise<WasmModule>
}
