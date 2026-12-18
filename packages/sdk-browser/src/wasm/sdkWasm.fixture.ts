import { requireSdkWasm } from './sdkWasm.ts'

// Node cannot fetch the module by its URL: the tests hand it the bytes the repository ships, once,
// before anything cuts a page. A Chrome proof's page reaches this fixture too
// (`tests/kit/device/sharedSceneProof.ts`), served over HTTP: there the module is taken by its URL,
// as the engine takes it, and Node's file system is never imported — no browser resolves `node:fs`.
const fileBytes = async () => {
  const { readFile } = await import('node:fs/promises')
  return readFile(new URL('./kernels.wasm', import.meta.url))
}

/** The SDK WebAssembly module, instantiated for the tests. */
export const sdkWasm = await requireSdkWasm(
  import.meta.url.startsWith('file:') ? fileBytes : undefined,
)
