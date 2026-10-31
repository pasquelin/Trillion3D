// The page encoder of the SDK module (`packages/page-codec-wasm/src/encode.rs`, `encode_page`), the
// one the native compiler writes every cooked page with, on the module the repository ships: the
// tests' pages, the bytes and the counts a manifest records.
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import type { PageAttributes, PageTarget } from '../../../../sdk-core/src/page/pageInput.ts'
import { sdkWasm } from '../../wasm/sdkWasm.fixture.ts'
import { takeHeld } from '../../wasm/wasmArena.ts'
import { META } from '../../wasm/encodeAbi.ts'
import { refused } from './geometryPage.ts'
import { withPageRequest } from './pageRequest.ts'

/** What the encoder returns of a page, read from its answer `meta`. */
function pageResult(meta: Uint32Array) {
  return {
    vertexCount: meta[META.VERTEX_COUNT],
    indexCount: meta[META.INDEX_COUNT],
    flags: meta[META.FLAGS],
    uncompressedBytes: meta[META.DECODED_BYTES],
    // What the page takes in the pool once the install pass has written it.
    residentBytes: meta[META.RESIDENT_BYTES],
    // The box of the positions the page decodes to, its six words from `LOW_X` to `HIGH_Z`: the
    // low corner then the high one, what a view's culling bounds it by.
    min: [0, 1, 2].map((axis) => fromF32Bits(meta[META.LOW_X + axis])),
    max: [2, 1, 0].map((back) => fromF32Bits(meta[META.HIGH_Z - back])),
  }
}

/** Encodes one page of `sourceIndices` over `attributes`, its positions on cells of
 *  `2 ** -positionPrecision` centimetre. */
export const encodePage = (
  sourceIndices: ArrayLike<number>,
  attributes: PageAttributes,
  positionPrecision = 7,
  targets: readonly PageTarget[] = [],
) =>
  withPageRequest(
    sdkWasm,
    sourceIndices,
    attributes,
    positionPrecision,
    targets,
    (request, meta, answer) => {
      const status = sdkWasm.encode_page(request, meta)
      if (status !== 0) refused(answer())
      return { ...pageResult(answer()), data: new Uint8Array(takeHeld(sdkWasm)[0]) }
    },
  )
