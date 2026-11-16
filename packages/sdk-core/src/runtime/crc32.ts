// CRC-32 (the IEEE polynomial, reflected), read by the capture's zip
// (`../../../sdk-browser/src/modules/stats/panel/zip.ts`) and the glTF export's PNG
// (`../../../sdk-browser/src/modules/gltfExport/png.ts`): here, apart from either, so neither pulls
// the other into its chunk — the zip belongs to the instruments, which the CDN core never holds.

/** The CRC-32 tables (the IEEE polynomial, reflected), made once: table k (`T[k * 256 + byte]`)
 *  the register after `byte` then k zero bytes, so eight bytes are folded a step (slicing by 8). */
const T = (() => {
  const t = new Uint32Array(256 * 8)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  for (let n = 0; n < 256; n++)
    for (let k = 1; k < 8; k++)
      t[k * 256 + n] = (t[(k - 1) * 256 + n] >>> 8) ^ t[t[(k - 1) * 256 + n] & 0xff]
  return t
})()

/** The CRC-32 register after `bytes`, from `c` (`0xffffffff` at the start): eight bytes a step,
 *  then the last one by one. */
export function crcOn(c: number, bytes: Uint8Array) {
  const whole = bytes.length & ~7
  let i = 0
  for (; i < whole; i += 8) {
    const low = c ^ (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24))
    c =
      T[7 * 256 + (low & 0xff)] ^
      T[6 * 256 + ((low >>> 8) & 0xff)] ^
      T[5 * 256 + ((low >>> 16) & 0xff)] ^
      T[4 * 256 + (low >>> 24)] ^
      T[3 * 256 + bytes[i + 4]] ^
      T[2 * 256 + bytes[i + 5]] ^
      T[256 + bytes[i + 6]] ^
      T[bytes[i + 7]]
  }
  for (; i < bytes.length; i++) c = T[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

/** The CRC-32 of `bytes`: a zip entry's, a PNG chunk's. */
export const crc32 = (bytes: Uint8Array) => (crcOn(0xffffffff, bytes) ^ 0xffffffff) >>> 0
