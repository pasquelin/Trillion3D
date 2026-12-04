// The shipped files a world needs, each with a copy as a JavaScript module beside it (`<file>.js`):
// a page whose security policy lets the engine's code in from its origin (`script-src`) but refuses
// its fetches there (`connect-src`) — a sandboxed artifact's, a CDN page's — imports the copy
// instead (`packages/sdk-browser/src/geometry/cluster/shippedBytes.ts`). The cloud files, 16 MB, have
// none: their copies would weigh more than the package can carry.

/** The files under `packages/` that ship a copy as code, each named by the module that reads it
 *  (`shippedBytes`, `copy`). */
export const CODE_COPIES = [
  'sdk-browser/src/wasm/kernels.wasm',
  'sdk-browser/src/lighting/direct/skinTable.bin',
  'sdk-browser/src/gpu/noise/blueNoise.bin',
]

/** The copy of `bytes` as a JavaScript module: their base64, its default export. */
export const codeCopy = (bytes: Uint8Array) =>
  `export default "${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}"\n`
