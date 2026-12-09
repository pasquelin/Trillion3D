/** A quantized geometry page of one triangle at `url`, of the flags `flags`: 64 bytes resident at
 *  the start of its slot, 128 decoded; its digest is its address. */
export const trianglePage = (url: string, flags = 0) => ({
  url,
  sha256: url,
  bytes: 64,
  residentBytes: 64,
  residentOffset: 0,
  vertexCount: 3,
  indexCount: 3,
  flags,
  uncompressedBytes: 128,
})
